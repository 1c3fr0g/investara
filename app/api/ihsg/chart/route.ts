import { NextResponse, type NextRequest } from "next/server";
import YahooFinance from "yahoo-finance2";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

type IhsgCandle = {
  time: number; // epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type IhsgChartPayload = {
  kode: string;
  symbol: string;
  interval: string;
  regularMarketPrice: number | null;
  regularMarketTime: number | null;
  candles: IhsgCandle[];
  updatedAt: number;
};

const ihsgChartCache = new Map<string, { at: number; data: IhsgChartPayload }>();

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const intervalParam = (sp.get("interval") || "15m").toLowerCase();
  const force = sp.get("refresh") === "1";

  let yfInterval: "1m" | "5m" | "15m" | "60m" | "1d" | "1wk" = "15m";
  let lookbackDays = 60;
  let cacheTtl = 15_000;

  switch (intervalParam) {
    case "1":
    case "1m":
      yfInterval = "1m";
      lookbackDays = 5;
      cacheTtl = 5_000;
      break;
    case "5":
    case "5m":
      yfInterval = "5m";
      lookbackDays = 30;
      cacheTtl = 10_000;
      break;
    case "15":
    case "15m":
      yfInterval = "15m";
      lookbackDays = 60;
      cacheTtl = 15_000;
      break;
    case "60":
    case "60m":
    case "1h":
      yfInterval = "60m";
      lookbackDays = 180;
      cacheTtl = 30_000;
      break;
    case "d":
    case "1d":
      yfInterval = "1d";
      lookbackDays = 730;
      cacheTtl = 60_000;
      break;
    case "w":
    case "1w":
    case "1wk":
      yfInterval = "1wk";
      lookbackDays = 1825;
      cacheTtl = 300_000;
      break;
  }

  const now = Date.now();
  const hit = ihsgChartCache.get(yfInterval);
  if (!force && hit && now - hit.at < cacheTtl) {
    return NextResponse.json(hit.data, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const period1 = new Date(now - lookbackDays * 86_400_000);
    const result = await yf.chart(
      "^JKSE",
      { period1, interval: yfInterval },
      { fetchOptions: { signal: AbortSignal.timeout(7_000) } }
    );

    const quotes = result?.quotes ?? [];
    const candles: IhsgCandle[] = [];
    for (const q of quotes) {
      if (!q.date || q.open == null || q.high == null || q.low == null || q.close == null) continue;
      if (q.open <= 0 || q.high <= 0 || q.low <= 0 || q.close <= 0) continue;
      candles.push({
        time: new Date(q.date).getTime(),
        open: q.open,
        high: q.high,
        low: q.low,
        close: q.close,
        volume: typeof q.volume === "number" && q.volume >= 0 ? q.volume : 0,
      });
    }

    const meta = result?.meta;
    const payload: IhsgChartPayload = {
      kode: "IHSG",
      symbol: "^JKSE",
      interval: yfInterval,
      regularMarketPrice: typeof meta?.regularMarketPrice === "number" ? meta.regularMarketPrice : null,
      regularMarketTime: meta?.regularMarketTime ? new Date(meta.regularMarketTime).getTime() : null,
      candles,
      updatedAt: now,
    };

    if (candles.length > 0) {
      ihsgChartCache.set(yfInterval, { at: now, data: payload });
    }
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (hit) {
      return NextResponse.json(hit.data, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memuat candlestick IHSG" },
      { status: 500 }
    );
  }
}
