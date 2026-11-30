import { NextResponse, type NextRequest } from "next/server";
import YahooFinance from "yahoo-finance2";
import {
  fetchBinanceKlines,
  fetchBybitKlines,
  fetchCoinbaseCandles,
  normalizeBinanceInterval,
  normalizeBinancePair,
  type BinanceCandle,
  type BinanceInterval,
  type CryptoChartResponse,
  type CryptoChartSource,
  type CryptoWsProvider,
} from "@/lib/binanceChart";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });
const chartCache = new Map<string, { at: number; data: CryptoChartResponse }>();

async function fetchYahooCryptoFallback(
  symbol: string,
  interval: BinanceInterval
): Promise<BinanceCandle[]> {
  const yfInterval: "1m" | "5m" | "15m" | "60m" | "1d" | "1wk" =
    interval === "1m"
      ? "1m"
      : interval === "5m"
      ? "5m"
      : interval === "15m"
      ? "15m"
      : interval === "1h" || interval === "4h"
      ? "60m"
      : interval === "1w"
      ? "1wk"
      : "1d";

  const lookbackDays =
    interval === "1m"
      ? 2
      : interval === "5m"
      ? 7
      : interval === "15m"
      ? 14
      : interval === "1h" || interval === "4h"
      ? 45
      : interval === "1w"
      ? 1095
      : 365;

  const period1 = new Date(Date.now() - lookbackDays * 86_400_000);
  const res = await yf.chart(
    `${symbol}-USD`,
    { period1, interval: yfInterval },
    { fetchOptions: { signal: AbortSignal.timeout(6_000) } }
  );

  const raw = res?.quotes ?? [];
  const candles: BinanceCandle[] = [];
  for (const q of raw) {
    if (!q.date || q.open == null || q.high == null || q.low == null || q.close == null) continue;
    if (q.open <= 0 || q.high <= 0 || q.low <= 0 || q.close <= 0) continue;
    candles.push({
      time: Math.floor(new Date(q.date).getTime() / 1000),
      open: q.open,
      high: q.high,
      low: q.low,
      close: q.close,
      volume: typeof q.volume === "number" && q.volume >= 0 ? q.volume : 0,
    });
  }
  candles.sort((a, b) => a.time - b.time);
  const deduped: BinanceCandle[] = [];
  for (const c of candles) {
    if (deduped.length > 0 && deduped[deduped.length - 1].time === c.time) {
      deduped[deduped.length - 1] = c;
    } else {
      deduped.push(c);
    }
  }
  return deduped;
}

export async function GET(
  req: NextRequest,
  ctx: RouteContext<"/api/crypto/[symbol]/chart">
) {
  const { symbol: rawSym } = await ctx.params;
  const { symbol, pair } = normalizeBinancePair(rawSym || "");

  if (!/^[A-Z0-9]{1,20}$/.test(symbol)) {
    return NextResponse.json({ error: "Simbol kripto tidak valid" }, { status: 400 });
  }

  const sp = req.nextUrl.searchParams;
  const interval = normalizeBinanceInterval(sp.get("interval"));
  const force = sp.get("refresh") === "1";
  const limit = Math.max(50, Math.min(1000, Number(sp.get("limit")) || 500));

  const cacheKey = `${pair}_${interval}_${limit}`;
  const cacheTtl = interval === "1m" || interval === "5m" ? 4_000 : 10_000;
  const cached = chartCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < cacheTtl) {
    return NextResponse.json(cached.data, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    let source: CryptoChartSource = "binance";
    let wsProvider: CryptoWsProvider = "binance";
    let candles: BinanceCandle[] | null = null;

    // Special direct exchange routing for coins not listed as *USDT on Binance Spot
    if (symbol === "USDT") {
      candles = await fetchCoinbaseCandles("USDT", interval);
      source = "coinbase";
      wsProvider = "polling";
    } else if (symbol === "KAS") {
      candles = await fetchBybitKlines("KASUSDT", interval, limit);
      source = "bybit";
      wsProvider = "bybit";
    } else {
      candles = await fetchBinanceKlines(pair, interval, limit);
      if (candles && candles.length > 0) {
        source = "binance";
        wsProvider = "binance";
      } else {
        // Fallback to Bybit Spot (also supports real-time WebSocket!)
        candles = await fetchBybitKlines(pair, interval, limit);
        if (candles && candles.length > 0) {
          source = "bybit";
          wsProvider = "bybit";
        }
      }
    }

    // Secondary fallback: Coinbase USD pair
    if (!candles || candles.length === 0) {
      candles = await fetchCoinbaseCandles(symbol, interval);
      if (candles && candles.length > 0) {
        source = "coinbase";
        wsProvider = "polling";
      }
    }

    // Final fallback: Yahoo Finance
    if (!candles || candles.length === 0) {
      source = "yahoo";
      wsProvider = "polling";
      candles = await fetchYahooCryptoFallback(symbol, interval).catch(() => []);
    }

    if (!candles || candles.length === 0) {
      if (cached) {
        return NextResponse.json(cached.data, { headers: { "Cache-Control": "no-store" } });
      }
      return NextResponse.json(
        { error: `Data candlestick ${pair} belum tersedia saat ini` },
        { status: 503 }
      );
    }

    const payload: CryptoChartResponse = {
      symbol,
      pair: source === "coinbase" ? `${symbol}-USD` : pair,
      interval,
      source,
      wsProvider,
      candles,
      lastPrice: candles[candles.length - 1]?.close ?? null,
      updatedAt: Date.now(),
    };

    chartCache.set(cacheKey, { at: Date.now(), data: payload });
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (cached) {
      return NextResponse.json(cached.data, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memuat candlestick kripto" },
      { status: 500 }
    );
  }
}
