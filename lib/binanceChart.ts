export type BinanceInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w";

export type BinanceCandle = {
  time: number; // UTC epoch seconds (TradingView Lightweight Charts format)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type CryptoChartSource = "binance" | "bybit" | "coinbase" | "yahoo";
export type CryptoWsProvider = "binance" | "bybit" | "polling";

export type CryptoChartResponse = {
  symbol: string;
  pair: string;
  interval: BinanceInterval;
  source: CryptoChartSource;
  wsProvider: CryptoWsProvider;
  candles: BinanceCandle[];
  lastPrice: number | null;
  updatedAt: number;
};

const VALID_INTERVALS = new Set<BinanceInterval>(["1m", "5m", "15m", "1h", "4h", "1d", "1w"]);

const SYMBOL_ALIASES: Record<string, string> = {
  MATIC: "POL",
  RNDR: "RENDER",
};

export function normalizeBinanceInterval(raw: string | null | undefined): BinanceInterval {
  const s = (raw || "15m").trim().toLowerCase();
  if (s === "1") return "1m";
  if (s === "5") return "5m";
  if (s === "15") return "15m";
  if (s === "60" || s === "60m") return "1h";
  if (s === "240" || s === "240m") return "4h";
  if (s === "d" || s === "1d") return "1d";
  if (s === "w" || s === "1wk" || s === "1w") return "1w";
  return VALID_INTERVALS.has(s as BinanceInterval) ? (s as BinanceInterval) : "15m";
}

export function normalizeBinancePair(rawSymbol: string): { symbol: string; pair: string } {
  const clean = rawSymbol
    .toUpperCase()
    .trim()
    .replace(/^(?:BINANCE|BYBIT|COINBASE|OKX):/i, "")
    .replace(/-USD$/i, "")
    .replace(/USDT$/i, "");
  const base = rawSymbol.toUpperCase().trim() === "USDT" ? "USDT" : clean;
  const mapped = SYMBOL_ALIASES[base] ?? base;
  return {
    symbol: base,
    pair: `${mapped}USDT`,
  };
}

function sortAndDedupeCandles(candles: BinanceCandle[]): BinanceCandle[] {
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

export function parseBinanceKlines(raw: unknown): BinanceCandle[] {
  if (!Array.isArray(raw)) return [];
  const candles: BinanceCandle[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const openTimeMs = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if (
      !Number.isFinite(openTimeMs) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0
    ) {
      continue;
    }
    candles.push({
      time: Math.floor(openTimeMs / 1000),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  return sortAndDedupeCandles(candles);
}

export function toBybitInterval(interval: BinanceInterval): string {
  switch (interval) {
    case "1m": return "1";
    case "5m": return "5";
    case "15m": return "15";
    case "1h": return "60";
    case "4h": return "240";
    case "1d": return "D";
    case "1w": return "W";
  }
}

export function parseBybitKlines(raw: unknown): BinanceCandle[] {
  const list = (raw as { result?: { list?: unknown[] } })?.result?.list;
  if (!Array.isArray(list)) return [];
  const candles: BinanceCandle[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const openTimeMs = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if (!Number.isFinite(openTimeMs) || open <= 0 || high <= 0 || low <= 0 || close <= 0) continue;
    candles.push({
      time: Math.floor(openTimeMs / 1000),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  return sortAndDedupeCandles(candles);
}

export function parseCoinbaseCandles(raw: unknown): BinanceCandle[] {
  if (!Array.isArray(raw)) return [];
  // Coinbase format: [timeSec, low, high, open, close, volume]
  const candles: BinanceCandle[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const time = Number(row[0]);
    const low = Number(row[1]);
    const high = Number(row[2]);
    const open = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if (!Number.isFinite(time) || open <= 0 || high <= 0 || low <= 0 || close <= 0) continue;
    candles.push({
      time: Math.floor(time),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  return sortAndDedupeCandles(candles);
}

const BINANCE_REST_HOSTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
  "https://api.binance.me",
];

export async function fetchBinanceKlines(
  pair: string,
  interval: BinanceInterval,
  limit = 500
): Promise<BinanceCandle[] | null> {
  const clampedLimit = Math.max(20, Math.min(1000, limit));
  for (const host of BINANCE_REST_HOSTS) {
    try {
      const url = `${host}/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(interval)}&limit=${clampedLimit}`;
      const res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;
      const json = await res.json();
      const parsed = parseBinanceKlines(json);
      if (parsed.length > 0) return parsed;
    } catch {
      // Try next Binance mirror host
    }
  }
  return null;
}

export async function fetchBybitKlines(
  pair: string,
  interval: BinanceInterval,
  limit = 500
): Promise<BinanceCandle[] | null> {
  const clampedLimit = Math.max(20, Math.min(1000, limit));
  const bybitIv = toBybitInterval(interval);
  try {
    const url = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(bybitIv)}&limit=${clampedLimit}`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_500),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = parseBybitKlines(json);
    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export async function fetchCoinbaseCandles(
  symbol: string,
  interval: BinanceInterval
): Promise<BinanceCandle[] | null> {
  const granMap: Record<BinanceInterval, number> = {
    "1m": 60,
    "5m": 300,
    "15m": 900,
    "1h": 3600,
    "4h": 21600, // 6h closest supported by Coinbase Exchange
    "1d": 86400,
    "1w": 86400,
  };
  const granularity = granMap[interval];
  try {
    const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(symbol)}-USD/candles?granularity=${granularity}`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_500),
      headers: { Accept: "application/json", "User-Agent": "Investara/1.0" },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = parseCoinbaseCandles(json);
    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}
