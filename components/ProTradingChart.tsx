"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  normalizeBinancePair,
  toBybitInterval,
  type BinanceCandle,
  type BinanceInterval,
  type CryptoChartResponse,
  type CryptoWsProvider,
} from "@/lib/binanceChart";
import { USD_TO_IDR } from "@/lib/cryptoCurrency";
import {
  calculateBollingerBandsSeries,
  calculateEMASeries,
  calculateMACDSeries,
  calculateRSISeries,
  calculateSMASeries,
  calculateVWAPSeries,
} from "@/lib/technical";
import { cleanAssetSymbol, type TvAssetType } from "@/lib/tvSymbol";

export type DrawingTool = "cursor" | "trendline" | "hline" | "ray" | "fib" | "measure";
export type ChartStyleType = "candle" | "bar" | "area" | "line";
export type ScaleModeType = "normal" | "log" | "pct";
export type DateRangePreset = "1D" | "5D" | "1M" | "3M" | "6M" | "YTD" | "1Y" | "ALL";

export type ChartDrawing =
  | { id: string; tool: "hline"; p1: number; color: string }
  | { id: string; tool: "trendline" | "ray" | "fib" | "measure"; t1: number; p1: number; t2: number; p2: number; color: string };

export type ChartTradePlanOverlay = {
  entryLow: number;
  entryHigh: number;
  tp1Price: number;
  tp2Price: number;
  slPrice: number;
  label?: string;
};

interface ProTradingChartProps {
  symbol: string;
  type: TvAssetType;
  height?: number;
  theme?: "dark" | "light";
  defaultInterval?: BinanceInterval;
  isMarketOpen?: boolean;
  onLivePrice?: (price: number) => void;
  tradePlan?: ChartTradePlanOverlay | null;
}

type IndicatorFlags = {
  ema9: boolean;
  ma20: boolean;
  ma50: boolean;
  ma200: boolean;
  bb: boolean;
  vwap: boolean;
  rsi: boolean;
  macd: boolean;
};

type IndicatorSnapshot = {
  ema9: number | null;
  ma20: number | null;
  ma50: number | null;
  ma200: number | null;
  bbUpper: number | null;
  bbLower: number | null;
  vwap: number | null;
  rsi: number | null;
  macd: number | null;
  signal: number | null;
};

type HudData = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  prevClose: number | null;
  volume: number;
  isHover: boolean;
  point: { x: number; y: number } | null;
  ind: IndicatorSnapshot;
};

type ProjectedDrawing =
  | { id: string; tool: "hline"; y: number; color: string; priceLabel: string }
  | { id: string; tool: "trendline" | "ray"; ax: number; ay: number; bx: number; by: number; color: string; isDraft?: boolean }
  | { id: string; tool: "fib"; ax: number; ay: number; bx: number; by: number; levels: { label: string; color: string; y: number; priceLabel: string }[]; isDraft?: boolean }
  | { id: string; tool: "measure"; ax: number; ay: number; bx: number; by: number; labelTxt: string; isGain: boolean };

type StreamBadgeState = "connecting" | "binance_ws" | "bybit_ws" | "polling" | "idx_delayed" | "closed" | "error";

const EMPTY_IND: IndicatorSnapshot = {
  ema9: null,
  ma20: null,
  ma50: null,
  ma200: null,
  bbUpper: null,
  bbLower: null,
  vwap: null,
  rsi: null,
  macd: null,
  signal: null,
};

const CRYPTO_INTERVALS: { id: BinanceInterval; label: string }[] = [
  { id: "1m", label: "1M" },
  { id: "5m", label: "5M" },
  { id: "15m", label: "15M" },
  { id: "1h", label: "1H" },
  { id: "4h", label: "4H" },
  { id: "1d", label: "1D" },
  { id: "1w", label: "1W" },
];

const IDX_INTERVALS: { id: BinanceInterval; label: string }[] = [
  { id: "1m", label: "1M" },
  { id: "5m", label: "5M" },
  { id: "15m", label: "15M" },
  { id: "1h", label: "1H" },
  { id: "1d", label: "1D" },
  { id: "1w", label: "1W" },
];

const DATE_RANGES: { id: DateRangePreset; label: string; days: number | "YTD" | "ALL"; bestTf: BinanceInterval }[] = [
  { id: "1D", label: "1H", days: 1, bestTf: "5m" },
  { id: "5D", label: "5H", days: 5, bestTf: "15m" },
  { id: "1M", label: "1B", days: 30, bestTf: "1h" },
  { id: "3M", label: "3B", days: 90, bestTf: "1d" },
  { id: "6M", label: "6B", days: 180, bestTf: "1d" },
  { id: "YTD", label: "YTD", days: "YTD", bestTf: "1d" },
  { id: "1Y", label: "1Th", days: 365, bestTf: "1d" },
  { id: "ALL", label: "Semua", days: "ALL", bestTf: "1w" },
];

const BINANCE_WS_HOSTS = [
  "wss://data-stream.binance.vision/ws",
  "wss://stream.binance.com:9443/ws",
];

const FIB_LEVELS = [
  { ratio: 0, label: "0%", color: "#71717a" },
  { ratio: 0.236, label: "23.6%", color: "#ef4444" },
  { ratio: 0.382, label: "38.2%", color: "#f59e0b" },
  { ratio: 0.5, label: "50%", color: "#22c55e" },
  { ratio: 0.618, label: "61.8%", color: "#06b6d4" },
  { ratio: 0.786, label: "78.6%", color: "#8b5cf6" },
  { ratio: 1, label: "100%", color: "#71717a" },
];

const TOOL_COLORS: Record<Exclude<DrawingTool, "cursor">, string> = {
  trendline: "#3b82f6",
  hline: "#f59e0b",
  ray: "#06b6d4",
  fib: "#8b5cf6",
  measure: "#10b981",
};

function intervalToSeconds(iv: BinanceInterval): number {
  switch (iv) {
    case "1m": return 60;
    case "5m": return 300;
    case "15m": return 900;
    case "1h": return 3600;
    case "4h": return 14400;
    case "1d": return 86400;
    case "1w": return 604800;
  }
}

function formatPriceLabel(val: number, type: TvAssetType, currency: "USDT" | "IDR"): string {
  if (!Number.isFinite(val)) return "-";
  if (type === "index") {
    return val.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (type === "stock" || currency === "IDR") {
    return val >= 100
      ? `Rp ${Math.round(val).toLocaleString("id-ID")}`
      : `Rp ${val.toLocaleString("id-ID", { maximumFractionDigits: 4 })}`;
  }
  const decimals = val >= 1000 ? 2 : val >= 1 ? 4 : val >= 0.01 ? 5 : 7;
  return `$${val.toLocaleString("en-US", {
    minimumFractionDigits: Math.min(2, decimals),
    maximumFractionDigits: decimals,
  })}`;
}

function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return "0";
  if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return vol >= 10 ? vol.toFixed(1) : vol.toFixed(3);
}

function getPricePrecision(samplePrice: number, type: TvAssetType, currency: "USDT" | "IDR"): { precision: number; minMove: number } {
  if (type === "index") return { precision: 2, minMove: 0.01 };
  if (type === "stock") return { precision: 0, minMove: 1 };
  if (currency === "IDR") {
    return samplePrice >= 100 ? { precision: 0, minMove: 1 } : { precision: 2, minMove: 0.01 };
  }
  if (samplePrice >= 1000) return { precision: 2, minMove: 0.01 };
  if (samplePrice >= 1) return { precision: 4, minMove: 0.0001 };
  if (samplePrice >= 0.01) return { precision: 5, minMove: 0.00001 };
  return { precision: 7, minMove: 0.0000001 };
}

function formatWibFull(epochSec: number, isDaily: boolean): string {
  const d = new Date(epochSec * 1000);
  const str = d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: isDaily ? undefined : "2-digit",
    minute: isDaily ? undefined : "2-digit",
  });
  return isDaily ? str : `${str} WIB`;
}

function formatCrosshairTimeWib(time: Time): string {
  const sec = typeof time === "number" ? time : 0;
  if (!sec) return "";
  const d = new Date(sec * 1000);
  return (
    d.toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }) + " WIB"
  );
}

function formatTickMarkWib(time: Time, tickMarkType: TickMarkType): string {
  const sec = typeof time === "number" ? time : 0;
  if (!sec) return "";
  const d = new Date(sec * 1000);
  if (tickMarkType === TickMarkType.Year) {
    return d.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", year: "numeric" });
  }
  if (tickMarkType === TickMarkType.Month) {
    return d.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", month: "short" });
  }
  if (tickMarkType === TickMarkType.DayOfMonth) {
    return d.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short" });
  }
  return d.toLocaleTimeString("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatCountdown(remainingSec: number): string {
  if (remainingSec <= 0) return "00:00";
  const hrs = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function toStockApiInterval(iv: BinanceInterval): string {
  if (iv === "1h" || iv === "4h") return "60m";
  if (iv === "1w") return "1wk";
  return iv;
}

export function ProTradingChart({
  symbol,
  type,
  height = 580,
  theme = "light",
  defaultInterval = "15m",
  isMarketOpen = true,
  onLivePrice,
  tradePlan = null,
}: ProTradingChartProps) {
  const cleanSymbol = cleanAssetSymbol(symbol);
  const { pair: defaultBinancePair } = normalizeBinancePair(symbol);
  const drawingStorageKey = `investara_tv_drawings_v1_${type}_${cleanSymbol}`;

  const chartHostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<"Candlestick" | "Bar" | "Area" | "Line"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const tradePlanLinesRef = useRef<IPriceLine[]>([]);
  const [showTradePlan, setShowTradePlan] = useState(true);
  const overlayRefs = useRef<{
    ema9: ISeriesApi<"Line"> | null;
    ma20: ISeriesApi<"Line"> | null;
    ma50: ISeriesApi<"Line"> | null;
    ma200: ISeriesApi<"Line"> | null;
    bbUpper: ISeriesApi<"Line"> | null;
    bbLower: ISeriesApi<"Line"> | null;
    vwap: ISeriesApi<"Line"> | null;
    rsi: ISeriesApi<"Line"> | null;
    rsi70: ISeriesApi<"Line"> | null;
    rsi30: ISeriesApi<"Line"> | null;
    macdLine: ISeriesApi<"Line"> | null;
    macdSignal: ISeriesApi<"Line"> | null;
    macdHist: ISeriesApi<"Histogram"> | null;
  }>({
    ema9: null,
    ma20: null,
    ma50: null,
    ma200: null,
    bbUpper: null,
    bbLower: null,
    vwap: null,
    rsi: null,
    rsi70: null,
    rsi30: null,
    macdLine: null,
    macdSignal: null,
    macdHist: null,
  });

  const candlesRef = useRef<BinanceCandle[]>([]);
  const indicatorCacheRef = useRef<{
    ema9: (number | null)[];
    ma20: (number | null)[];
    ma50: (number | null)[];
    ma200: (number | null)[];
    bbUpper: (number | null)[];
    bbLower: (number | null)[];
    vwap: (number | null)[];
    rsi: (number | null)[];
    macd: (number | null)[];
    signal: (number | null)[];
  }>({
    ema9: [],
    ma20: [],
    ma50: [],
    ma200: [],
    bbUpper: [],
    bbLower: [],
    vwap: [],
    rsi: [],
    macd: [],
    signal: [],
  });
  const onLivePriceRef = useRef(onLivePrice);
  const lastCrosshairPriceRef = useRef<number | null>(null);

  const [interval, setIntervalState] = useState<BinanceInterval>(defaultInterval);
  const [activeRangePreset, setActiveRangePreset] = useState<DateRangePreset | null>(null);
  const [chartStyle, setChartStyle] = useState<ChartStyleType>("candle");
  const [scaleMode, setScaleMode] = useState<ScaleModeType>("normal");
  const [currency, setCurrency] = useState<"USDT" | "IDR">("USDT");
  const [magnetMode, setMagnetMode] = useState<boolean>(true);
  const [showFloatingTooltip, setShowFloatingTooltip] = useState<boolean>(true);
  const [isScrolledBack, setIsScrolledBack] = useState<boolean>(false);
  const [wibClock, setWibClock] = useState<string>("--:--:--");
  const [countdownText, setCountdownText] = useState<string>("");
  const [streamBadge, setStreamBadge] = useState<StreamBadgeState>("connecting");
  const [activePair, setActivePair] = useState<string>(defaultBinancePair);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hud, setHud] = useState<HudData | null>(null);
  const [tickFlash, setTickFlash] = useState<"up" | "down" | null>(null);
  const [showIndMenu, setShowIndMenu] = useState(false);

  const [indicators, setIndicators] = useState<IndicatorFlags>({
    ema9: true,
    ma20: true,
    ma50: false,
    ma200: false,
    bb: false,
    vwap: false,
    rsi: false,
    macd: false,
  });

  // ── Drawing Tools State ──
  const [activeTool, setActiveTool] = useState<DrawingTool>("cursor");
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const [draftStart, setDraftStart] = useState<{ t: number; p: number } | null>(null);
  const [draftHover, setDraftHover] = useState<{ t: number; p: number } | null>(null);
  const [canvasBox, setCanvasBox] = useState<{ width: number; height: number }>({ width: 800, height });
  const [projectionTick, setProjectionTick] = useState(0);
  const [projectedDrawings, setProjectedDrawings] = useState<ProjectedDrawing[]>([]);
  const pendingRangeDaysRef = useRef<number | "YTD" | "ALL" | null>(null);

  const scale = type === "crypto" && currency === "IDR" ? USD_TO_IDR : 1;
  const scaleRef = useRef(scale);
  const currencyRef = useRef(currency);
  const indicatorsRef = useRef(indicators);
  const chartStyleRef = useRef(chartStyle);
  const intervalRef = useRef(interval);
  const magnetRef = useRef(magnetMode);
  const drawingsRef = useRef(drawings);

  useEffect(() => {
    onLivePriceRef.current = onLivePrice;
    scaleRef.current = scale;
    currencyRef.current = currency;
    indicatorsRef.current = indicators;
    chartStyleRef.current = chartStyle;
    intervalRef.current = interval;
    magnetRef.current = magnetMode;
    drawingsRef.current = drawings;
  }, [onLivePrice, scale, currency, indicators, chartStyle, interval, magnetMode, drawings]);

  // Live WIB clock + candle close countdown (exact TradingView behavior)
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setWibClock(
        now.toLocaleTimeString("id-ID", {
          timeZone: "Asia/Jakarta",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      );
      const stepSec = intervalToSeconds(intervalRef.current);
      const lastBar = candlesRef.current[candlesRef.current.length - 1];
      if (lastBar && (type === "crypto" || isMarketOpen)) {
        const nowSec = Math.floor(now.getTime() / 1000);
        const closeAt = lastBar.time + stepSec;
        const rem = closeAt - nowSec;
        setCountdownText(rem > 0 && rem <= stepSec ? formatCountdown(rem) : "");
      } else {
        setCountdownText("");
      }
    };
    const init = setTimeout(updateClock, 0);
    const t = setInterval(updateClock, 1000);
    return () => {
      clearTimeout(init);
      clearInterval(t);
    };
  }, [type, isMarketOpen]);

  // Helper: read indicator values at candle index
  const getIndicatorSnapshotAt = useCallback((idx: number): IndicatorSnapshot => {
    if (idx < 0) return EMPTY_IND;
    const c = indicatorCacheRef.current;
    return {
      ema9: c.ema9[idx] ?? null,
      ma20: c.ma20[idx] ?? null,
      ma50: c.ma50[idx] ?? null,
      ma200: c.ma200[idx] ?? null,
      bbUpper: c.bbUpper[idx] ?? null,
      bbLower: c.bbLower[idx] ?? null,
      vwap: c.vwap[idx] ?? null,
      rsi: c.rsi[idx] ?? null,
      macd: c.macd[idx] ?? null,
      signal: c.signal[idx] ?? null,
    };
  }, []);

  // Load saved drawings per asset from localStorage
  useEffect(() => {
    const loadTimer = setTimeout(() => {
      try {
        const raw = localStorage.getItem(drawingStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setDrawings(parsed);
            return;
          }
        }
      } catch {}
      setDrawings([]);
    }, 0);
    return () => clearTimeout(loadTimer);
  }, [drawingStorageKey]);

  const saveDrawings = useCallback(
    (next: ChartDrawing[]) => {
      setDrawings(next);
      try {
        localStorage.setItem(drawingStorageKey, JSON.stringify(next));
      } catch {}
    },
    [drawingStorageKey]
  );

  // TradingView Keyboard Shortcuts (Alt+H, Alt+T, Alt+F, Alt+R, Ctrl+Z, ESC)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if (e.key === "Escape") {
        setDraftStart(null);
        setDraftHover(null);
        setActiveTool("cursor");
        setShowIndMenu(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (drawingsRef.current.length > 0) {
          e.preventDefault();
          saveDrawings(drawingsRef.current.slice(0, -1));
        }
        return;
      }
      if (e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "h") {
          e.preventDefault();
          const p = lastCrosshairPriceRef.current ?? candlesRef.current[candlesRef.current.length - 1]?.close;
          if (p && p > 0) {
            saveDrawings([
              ...drawingsRef.current,
              {
                id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                tool: "hline",
                p1: p,
                color: TOOL_COLORS.hline,
              },
            ]);
          } else {
            setActiveTool("hline");
          }
        } else if (k === "t") {
          e.preventDefault();
          setActiveTool("trendline");
          setDraftStart(null);
          setDraftHover(null);
        } else if (k === "f") {
          e.preventDefault();
          setActiveTool("fib");
          setDraftStart(null);
          setDraftHover(null);
        } else if (k === "r") {
          e.preventDefault();
          chartRef.current?.timeScale().fitContent();
          chartRef.current?.priceScale("right").applyOptions({ autoScale: true });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saveDrawings]);

  // Apply date range visible window helper
  const applyVisibleRangePreset = useCallback((days: number | "YTD" | "ALL") => {
    const chart = chartRef.current;
    const arr = candlesRef.current;
    if (!chart || arr.length === 0) return;
    if (days === "ALL") {
      chart.timeScale().fitContent();
      return;
    }
    const lastSec = arr[arr.length - 1].time;
    let fromSec: number;
    if (days === "YTD") {
      const yr = new Date(lastSec * 1000).getUTCFullYear();
      fromSec = Math.floor(Date.UTC(yr, 0, 1) / 1000);
    } else {
      fromSec = lastSec - days * 86400;
    }
    const firstIdx = Math.max(0, arr.findIndex((c) => c.time >= fromSec));
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, firstIdx),
      to: arr.length + 5,
    });
  }, []);

  // Helper: sync all indicator series & store cache for live hover readout
  const syncAllIndicators = useCallback(
    (rawCandles: BinanceCandle[], s: number, flags: IndicatorFlags, iv: BinanceInterval) => {
      const ov = overlayRefs.current;
      const closes = rawCandles.map((c) => c.close * s);

      const ema9Vals = flags.ema9 ? calculateEMASeries(closes, 9) : [];
      const ma20Vals = flags.ma20 ? calculateSMASeries(closes, 20) : [];
      const ma50Vals = flags.ma50 ? calculateSMASeries(closes, 50) : [];
      const ma200Vals = flags.ma200 ? calculateSMASeries(closes, 200) : [];
      const bbSeries = flags.bb ? calculateBollingerBandsSeries(closes, 20, 2) : [];
      const vwapVals = flags.vwap
        ? calculateVWAPSeries(
            rawCandles.map((c) => ({
              time: c.time * 1000,
              high: c.high * s,
              low: c.low * s,
              close: c.close * s,
              volume: c.volume,
            })),
            iv !== "1d" && iv !== "1w"
          )
        : [];
      const rsiVals = flags.rsi ? calculateRSISeries(closes, 14) : [];
      const macdSeries = flags.macd ? calculateMACDSeries(closes, 12, 26, 9) : [];

      indicatorCacheRef.current = {
        ema9: ema9Vals,
        ma20: ma20Vals,
        ma50: ma50Vals,
        ma200: ma200Vals,
        bbUpper: bbSeries.map((b) => b.upper),
        bbLower: bbSeries.map((b) => b.lower),
        vwap: vwapVals,
        rsi: rsiVals,
        macd: macdSeries.map((m) => m.macd),
        signal: macdSeries.map((m) => m.signal),
      };

      const setLine = (series: ISeriesApi<"Line"> | null, vals: (number | null)[], enabled: boolean) => {
        if (!series) return;
        if (!enabled) {
          series.setData([]);
          return;
        }
        series.setData(
          rawCandles.flatMap((c, i) => (vals[i] !== null ? [{ time: c.time as UTCTimestamp, value: vals[i]! }] : []))
        );
      };

      setLine(ov.ema9, ema9Vals, flags.ema9);
      setLine(ov.ma20, ma20Vals, flags.ma20);
      setLine(ov.ma50, ma50Vals, flags.ma50);
      setLine(ov.ma200, ma200Vals, flags.ma200);
      setLine(ov.bbUpper, indicatorCacheRef.current.bbUpper, flags.bb);
      setLine(ov.bbLower, indicatorCacheRef.current.bbLower, flags.bb);
      setLine(ov.vwap, vwapVals, flags.vwap);

      if (ov.rsi && ov.rsi70 && ov.rsi30) {
        if (flags.rsi) {
          setLine(ov.rsi, rsiVals, true);
          ov.rsi70.setData(rawCandles.map((c) => ({ time: c.time as UTCTimestamp, value: 70 })));
          ov.rsi30.setData(rawCandles.map((c) => ({ time: c.time as UTCTimestamp, value: 30 })));
        } else {
          ov.rsi.setData([]);
          ov.rsi70.setData([]);
          ov.rsi30.setData([]);
        }
      }

      if (ov.macdLine && ov.macdSignal && ov.macdHist) {
        if (flags.macd) {
          setLine(ov.macdLine, indicatorCacheRef.current.macd, true);
          setLine(ov.macdSignal, indicatorCacheRef.current.signal, true);
          ov.macdHist.setData(
            rawCandles.flatMap((c, i) =>
              macdSeries[i]?.hist !== null && macdSeries[i]?.hist !== undefined
                ? [
                    {
                      time: c.time as UTCTimestamp,
                      value: macdSeries[i].hist!,
                      color: macdSeries[i].hist! >= 0 ? "rgba(34, 197, 94, 0.65)" : "rgba(251, 103, 103, 0.65)",
                    },
                  ]
                : []
            )
          );
        } else {
          ov.macdLine.setData([]);
          ov.macdSignal.setData([]);
          ov.macdHist.setData([]);
        }
      }
    },
    []
  );

  // Helper: render full dataset into chart
  const renderAllSeries = useCallback(
    (
      rawCandles: BinanceCandle[],
      s: number,
      cur: "USDT" | "IDR",
      style: ChartStyleType,
      flags: IndicatorFlags,
      iv: BinanceInterval,
      fitRange = false
    ) => {
      const main = mainSeriesRef.current;
      const vol = volumeSeriesRef.current;
      if (!main || !vol || rawCandles.length === 0) return;

      const latest = rawCandles[rawCandles.length - 1];
      const pf = getPricePrecision(latest.close * s, type, cur);
      main.applyOptions({
        priceFormat: { type: "price", precision: pf.precision, minMove: pf.minMove },
      });

      if (style === "candle" || style === "bar") {
        (main as ISeriesApi<"Candlestick" | "Bar">).setData(
          rawCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open * s,
            high: c.high * s,
            low: c.low * s,
            close: c.close * s,
          }))
        );
      } else {
        (main as ISeriesApi<"Area" | "Line">).setData(
          rawCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close * s,
          }))
        );
      }

      vol.setData(
        rawCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? "rgba(34, 197, 94, 0.35)" : "rgba(251, 103, 103, 0.35)",
        }))
      );

      syncAllIndicators(rawCandles, s, flags, iv);

      if (pendingRangeDaysRef.current !== null) {
        const presetDays = pendingRangeDaysRef.current;
        pendingRangeDaysRef.current = null;
        applyVisibleRangePreset(presetDays);
      } else if (fitRange && chartRef.current) {
        const visibleBars = Math.min(rawCandles.length, 95);
        chartRef.current.timeScale().setVisibleLogicalRange({
          from: Math.max(0, rawCandles.length - visibleBars),
          to: rawCandles.length + 5,
        });
      }
      setProjectionTick((t) => t + 1);
    },
    [syncAllIndicators, type, applyVisibleRangePreset]
  );

  // 1. Mount TradingView Lightweight Charts instance
  const hasRsiPane = indicators.rsi;
  const hasMacdPane = indicators.macd;

  useEffect(() => {
    const container = chartHostRef.current;
    if (!container) return;

    const isDark = theme === "dark";
    const initW = container.clientWidth || 800;
    const initH = container.clientHeight || height;

    const chart = createChart(container, {
      width: initW,
      height: initH,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? "#12141a" : "#ffffff" },
        textColor: isDark ? "#a1a1aa" : "#52525b",
        fontFamily: "Satoshi, -apple-system, BlinkMacSystemFont, sans-serif",
        panes: {
          separatorColor: isDark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)",
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: isDark ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.045)" },
        horzLines: { color: isDark ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.045)" },
      },
      crosshair: {
        mode: magnetRef.current ? CrosshairMode.MagnetOHLC : CrosshairMode.Normal,
        vertLine: {
          color: isDark ? "rgba(255,255,255,0.35)" : "rgba(24,24,27,0.35)",
          style: LineStyle.Dashed,
          labelBackgroundColor: isDark ? "#27272a" : "#18181b",
        },
        horzLine: {
          color: isDark ? "rgba(255,255,255,0.35)" : "rgba(24,24,27,0.35)",
          style: LineStyle.Dashed,
          labelBackgroundColor: isDark ? "#27272a" : "#18181b",
        },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
      rightPriceScale: {
        borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
        scaleMargins: { top: 0.1, bottom: 0.2 },
        mode:
          scaleMode === "log"
            ? PriceScaleMode.Logarithmic
            : scaleMode === "pct"
            ? PriceScaleMode.Percentage
            : PriceScaleMode.Normal,
      },
      timeScale: {
        borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        tickMarkFormatter: formatTickMarkWib,
      },
      localization: {
        locale: "id-ID",
        timeFormatter: formatCrosshairTimeWib,
      },
    });

    let mainSeries: ISeriesApi<"Candlestick" | "Bar" | "Area" | "Line">;
    if (chartStyle === "bar") {
      mainSeries = chart.addSeries(BarSeries, { upColor: "#22C55E", downColor: "#FB6767" });
    } else if (chartStyle === "area") {
      mainSeries = chart.addSeries(AreaSeries, {
        lineColor: "#22C55E",
        topColor: "rgba(34, 197, 94, 0.28)",
        bottomColor: "rgba(34, 197, 94, 0.02)",
        lineWidth: 2,
      });
    } else if (chartStyle === "line") {
      mainSeries = chart.addSeries(LineSeries, { color: "#22C55E", lineWidth: 2 });
    } else {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: "#22C55E",
        downColor: "#FB6767",
        borderVisible: false,
        wickUpColor: "#22C55E",
        wickDownColor: "#FB6767",
      });
    }

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    const ema9 = chart.addSeries(LineSeries, { color: "#06b6d4", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
    const ma20 = chart.addSeries(LineSeries, { color: "#8b5cf6", lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    const ma50 = chart.addSeries(LineSeries, { color: "#3b82f6", lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    const ma200 = chart.addSeries(LineSeries, { color: "#f97316", lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    const bbUpper = chart.addSeries(LineSeries, { color: "rgba(14,165,233,0.7)", lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
    const bbLower = chart.addSeries(LineSeries, { color: "rgba(14,165,233,0.7)", lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
    const vwap = chart.addSeries(LineSeries, { color: "#f59e0b", lineWidth: 2, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false });

    let nextPane = 1;
    let rsi: ISeriesApi<"Line"> | null = null;
    let rsi70: ISeriesApi<"Line"> | null = null;
    let rsi30: ISeriesApi<"Line"> | null = null;
    if (hasRsiPane) {
      const pIdx = nextPane++;
      rsi70 = chart.addSeries(LineSeries, { color: "rgba(244,63,94,0.45)", lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false }, pIdx);
      rsi30 = chart.addSeries(LineSeries, { color: "rgba(34,197,94,0.45)", lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false }, pIdx);
      rsi = chart.addSeries(LineSeries, { color: "#ec4899", lineWidth: 2, title: "RSI(14)" }, pIdx);
    }

    let macdLine: ISeriesApi<"Line"> | null = null;
    let macdSignal: ISeriesApi<"Line"> | null = null;
    let macdHist: ISeriesApi<"Histogram"> | null = null;
    if (hasMacdPane) {
      const pIdx = nextPane++;
      macdHist = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pIdx);
      macdLine = chart.addSeries(LineSeries, { color: "#3b82f6", lineWidth: 2, title: "MACD" }, pIdx);
      macdSignal = chart.addSeries(LineSeries, { color: "#f97316", lineWidth: 1, title: "Sig" }, pIdx);
    }

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    volumeSeriesRef.current = volumeSeries;
    overlayRefs.current = {
      ema9,
      ma20,
      ma50,
      ma200,
      bbUpper,
      bbLower,
      vwap,
      rsi,
      rsi70,
      rsi30,
      macdLine,
      macdSignal,
      macdHist,
    };

    const handleRangeChange = () => {
      setProjectionTick((t) => t + 1);
      const pos = chart.timeScale().scrollPosition();
      setIsScrolledBack(pos < -2);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);

    // Rich TradingView Hover Crosshair Inspector (every single candle + indicator values + cursor position)
    chart.subscribeCrosshairMove((param) => {
      const arr = candlesRef.current;
      if (!arr.length) return;

      if (param.point) {
        const hoveredRawP = mainSeries.coordinateToPrice(param.point.y);
        if (hoveredRawP !== null && Number.isFinite(hoveredRawP)) {
          lastCrosshairPriceRef.current = Number(hoveredRawP) / scaleRef.current;
        }
      }

      if (!param.time || !param.point || param.point.x < 0 || param.point.y < 0) {
        const lastIdx = arr.length - 1;
        const last = arr[lastIdx];
        if (last) {
          setHud({
            ...last,
            prevClose: lastIdx > 0 ? arr[lastIdx - 1].close : null,
            isHover: false,
            point: null,
            ind: getIndicatorSnapshotAt(lastIdx),
          });
        }
        return;
      }

      const t = Number(param.time);
      const idx = arr.findIndex((c) => c.time === t);
      if (idx >= 0) {
        const found = arr[idx];
        setHud({
          ...found,
          prevClose: idx > 0 ? arr[idx - 1].close : null,
          isHover: true,
          point: { x: param.point.x, y: param.point.y },
          ind: getIndicatorSnapshotAt(idx),
        });
      }
    });

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        const w = Math.floor(rect.width);
        const h = Math.floor(rect.height);
        chart.applyOptions({ width: w, height: h });
        setCanvasBox({ width: w, height: h });
        setProjectionTick((t) => t + 1);
      }
    });
    ro.observe(container);

    if (candlesRef.current.length > 0) {
      renderAllSeries(
        candlesRef.current,
        scaleRef.current,
        currencyRef.current,
        chartStyle,
        indicatorsRef.current,
        intervalRef.current,
        false
      );
    }

    return () => {
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      tradePlanLinesRef.current = [];
    };
  }, [theme, chartStyle, hasRsiPane, hasMacdPane, scaleMode, height, renderAllSeries, getIndicatorSnapshotAt]);

  // Auto Trade-Plan Overlay (Entry / TP1 / TP2 / SL horizontal price lines)
  useEffect(() => {
    const series = mainSeriesRef.current;
    if (!series) return;

    for (const line of tradePlanLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore if already removed with chart teardown
      }
    }
    tradePlanLinesRef.current = [];

    if (!showTradePlan || !tradePlan) return;

    const specs = [
      { price: tradePlan.tp2Price, title: "TP2", color: "#10b981", style: LineStyle.Dashed, width: 2 as const },
      { price: tradePlan.tp1Price, title: "TP1", color: "#14b8a6", style: LineStyle.Dotted, width: 1 as const },
      { price: tradePlan.entryHigh, title: "Entry", color: "#3b82f6", style: LineStyle.Solid, width: 2 as const },
      ...(tradePlan.entryLow < tradePlan.entryHigh
        ? [{ price: tradePlan.entryLow, title: "Entry Low", color: "#60a5fa", style: LineStyle.Dotted, width: 1 as const }]
        : []),
      { price: tradePlan.slPrice, title: "Stop Loss", color: "#ef4444", style: LineStyle.Dashed, width: 2 as const },
    ];

    const created: IPriceLine[] = [];
    for (const spec of specs) {
      if (!Number.isFinite(spec.price) || spec.price <= 0) continue;
      created.push(
        series.createPriceLine({
          price: spec.price,
          color: spec.color,
          lineWidth: spec.width,
          lineStyle: spec.style,
          axisLabelVisible: true,
          title: spec.title,
        })
      );
    }
    tradePlanLinesRef.current = created;

    return () => {
      for (const line of created) {
        try {
          series.removePriceLine(line);
        } catch {
          // ignore
        }
      }
      tradePlanLinesRef.current = [];
    };
  }, [showTradePlan, tradePlan, theme, chartStyle, hasRsiPane, hasMacdPane, scaleMode, height]);

  // Toggle Magnet crosshair dynamically without rebuilding the chart!
  useEffect(() => {
    chartRef.current?.applyOptions({
      crosshair: {
        mode: magnetMode ? CrosshairMode.MagnetOHLC : CrosshairMode.Normal,
      },
    });
  }, [magnetMode]);

  // Sync overlay toggles and currency changes
  useEffect(() => {
    if (candlesRef.current.length > 0) {
      renderAllSeries(candlesRef.current, scale, currency, chartStyle, indicators, interval, false);
    }
  }, [currency, indicators, scale, chartStyle, interval, renderAllSeries]);

  // 2. Data Fetching & Real-Time Live Streaming (Crypto WS / IDX Polling)
  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    let ws: WebSocket | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let flashTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerFlash = (dir: "up" | "down") => {
      setTickFlash(dir);
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        if (active) setTickFlash(null);
      }, 650);
    };

    const syncLatestHud = (arr: BinanceCandle[]) => {
      const lastIdx = arr.length - 1;
      if (lastIdx < 0) return;
      const last = arr[lastIdx];
      setHud((prev) =>
        prev?.isHover
          ? prev
          : {
              ...last,
              prevClose: lastIdx > 0 ? arr[lastIdx - 1].close : null,
              isHover: false,
              point: null,
              ind: getIndicatorSnapshotAt(lastIdx),
            }
      );
    };

    const applyRealtimeTick = (tick: BinanceCandle, forceOverlayRefresh: boolean) => {
      const arr = candlesRef.current;
      const prevClose = arr[arr.length - 1]?.close;
      if (arr.length > 0 && arr[arr.length - 1].time === tick.time) {
        arr[arr.length - 1] = tick;
      } else if (arr.length === 0 || tick.time > arr[arr.length - 1].time) {
        arr.push(tick);
        if (arr.length > 1000) arr.shift();
      } else {
        return;
      }

      const s = scaleRef.current;
      const main = mainSeriesRef.current;
      const style = chartStyleRef.current;
      if (main) {
        if (style === "candle" || style === "bar") {
          (main as ISeriesApi<"Candlestick" | "Bar">).update({
            time: tick.time as UTCTimestamp,
            open: tick.open * s,
            high: tick.high * s,
            low: tick.low * s,
            close: tick.close * s,
          });
        } else {
          (main as ISeriesApi<"Area" | "Line">).update({
            time: tick.time as UTCTimestamp,
            value: tick.close * s,
          });
        }
      }

      volumeSeriesRef.current?.update({
        time: tick.time as UTCTimestamp,
        value: tick.volume,
        color: tick.close >= tick.open ? "rgba(34, 197, 94, 0.35)" : "rgba(251, 103, 103, 0.35)",
      });

      const flags = indicatorsRef.current;
      if (forceOverlayRefresh || flags.ema9 || flags.ma20 || flags.ma50 || flags.ma200 || flags.bb || flags.vwap || flags.rsi || flags.macd) {
        syncAllIndicators(arr, s, flags, intervalRef.current);
      }

      if (prevClose !== undefined && tick.close !== prevClose) {
        triggerFlash(tick.close > prevClose ? "up" : "down");
      }

      syncLatestHud(arr);
      onLivePriceRef.current?.(tick.close);
      setProjectionTick((t) => t + 1);
    };

    const startCryptoPolling = (pairLabel: string) => {
      if (!active || pollTimer) return;
      setStreamBadge("polling");
      setActivePair(pairLabel);
      pollTimer = setInterval(async () => {
        if (!active || document.hidden) return;
        try {
          const res = await fetch(
            `/api/crypto/${encodeURIComponent(cleanSymbol)}/chart?interval=${interval}&limit=500&refresh=1`,
            { cache: "no-store", signal: ctrl.signal }
          );
          if (!res.ok) return;
          const json: CryptoChartResponse = await res.json();
          if (!active || !json.candles?.length) return;
          const prevLast = candlesRef.current[candlesRef.current.length - 1];
          const nextLast = json.candles[json.candles.length - 1];
          candlesRef.current = json.candles;
          renderAllSeries(json.candles, scaleRef.current, currencyRef.current, chartStyleRef.current, indicatorsRef.current, interval, false);
          if (prevLast && nextLast && nextLast.close !== prevLast.close) {
            triggerFlash(nextLast.close > prevLast.close ? "up" : "down");
          }
          syncLatestHud(json.candles);
          if (nextLast) onLivePriceRef.current?.(nextLast.close);
        } catch {}
      }, 4_000);
    };

    const connectBinanceWs = (pair: string, hostIndex = 0) => {
      if (!active) return;
      if (hostIndex >= BINANCE_WS_HOSTS.length || typeof WebSocket === "undefined") {
        startCryptoPolling(pair);
        return;
      }
      let opened = false;
      try {
        ws = new WebSocket(`${BINANCE_WS_HOSTS[hostIndex]}/${pair.toLowerCase()}@kline_${interval}`);
      } catch {
        connectBinanceWs(pair, hostIndex + 1);
        return;
      }
      const openTimeout = setTimeout(() => {
        if (!opened && ws) {
          try { ws.close(); } catch {}
        }
      }, 4_500);

      ws.onopen = () => {
        opened = true;
        clearTimeout(openTimeout);
        if (active) setStreamBadge("binance_ws");
      };
      ws.onmessage = (evt) => {
        if (!active) return;
        try {
          const msg = JSON.parse(evt.data as string);
          const k = msg?.k;
          if (!k) return;
          const tick: BinanceCandle = {
            time: Math.floor(Number(k.t) / 1000),
            open: Number(k.o),
            high: Number(k.h),
            low: Number(k.l),
            close: Number(k.c),
            volume: Number(k.v),
          };
          if (Number.isFinite(tick.close) && tick.close > 0) {
            applyRealtimeTick(tick, Boolean(k.x));
          }
        } catch {}
      };
      ws.onerror = () => clearTimeout(openTimeout);
      ws.onclose = () => {
        clearTimeout(openTimeout);
        if (!active) return;
        if (!opened) connectBinanceWs(pair, hostIndex + 1);
        else startCryptoPolling(pair);
      };
    };

    const connectBybitWs = (pair: string) => {
      if (!active || typeof WebSocket === "undefined") {
        startCryptoPolling(pair);
        return;
      }
      let opened = false;
      const bybitIv = toBybitInterval(interval);
      const topic = `kline.${bybitIv}.${pair}`;
      try {
        ws = new WebSocket("wss://stream.bybit.com/v5/public/spot");
      } catch {
        startCryptoPolling(pair);
        return;
      }
      const openTimeout = setTimeout(() => {
        if (!opened && ws) {
          try { ws.close(); } catch {}
        }
      }, 5_000);

      ws.onopen = () => {
        opened = true;
        clearTimeout(openTimeout);
        if (!active || !ws) return;
        setStreamBadge("bybit_ws");
        ws.send(JSON.stringify({ op: "subscribe", args: [topic] }));
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ op: "ping" }));
          }
        }, 20_000);
      };
      ws.onmessage = (evt) => {
        if (!active) return;
        try {
          const msg = JSON.parse(evt.data as string);
          const list = msg?.data;
          if (!Array.isArray(list) || !list.length) return;
          const k = list[0];
          const tick: BinanceCandle = {
            time: Math.floor(Number(k.start) / 1000),
            open: Number(k.open),
            high: Number(k.high),
            low: Number(k.low),
            close: Number(k.close),
            volume: Number(k.volume),
          };
          if (Number.isFinite(tick.close) && tick.close > 0) {
            applyRealtimeTick(tick, Boolean(k.confirm));
          }
        } catch {}
      };
      ws.onerror = () => clearTimeout(openTimeout);
      ws.onclose = () => {
        clearTimeout(openTimeout);
        if (pingTimer) clearInterval(pingTimer);
        if (active) startCryptoPolling(pair);
      };
    };

    const loadIdxCandles = async (isBackground = false) => {
      const apiIv = toStockApiInterval(interval);
      const url =
        type === "index"
          ? `/api/ihsg/chart?interval=${apiIv}${isBackground ? "&refresh=1" : ""}`
          : `/api/saham/${encodeURIComponent(cleanSymbol)}/chart?interval=${apiIv}${isBackground ? "&refresh=1" : ""}`;
      const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      if (!res.ok) throw new Error("Gagal memuat data candlestick bursa");
      const json = await res.json();
      const raw: { time: number; open: number; high: number; low: number; close: number; volume: number }[] =
        Array.isArray(json.candles) ? json.candles : [];

      const converted: BinanceCandle[] = [];
      for (const c of raw) {
        if (!(c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0)) continue;
        converted.push({
          time: c.time > 1e12 ? Math.floor(c.time / 1000) : Math.floor(c.time),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume ?? 0,
        });
      }
      converted.sort((a, b) => a.time - b.time);
      const deduped: BinanceCandle[] = [];
      for (const c of converted) {
        if (deduped.length > 0 && deduped[deduped.length - 1].time === c.time) deduped[deduped.length - 1] = c;
        else deduped.push(c);
      }

      if (!active) return;
      if (deduped.length === 0) throw new Error("Data candle belum tersedia untuk timeframe ini");

      const prevLast = candlesRef.current[candlesRef.current.length - 1];
      const nextLast = deduped[deduped.length - 1];
      candlesRef.current = deduped;
      renderAllSeries(deduped, 1, "IDR", chartStyleRef.current, indicatorsRef.current, interval, !isBackground);
      if (isBackground && prevLast && nextLast && nextLast.close !== prevLast.close) {
        triggerFlash(nextLast.close > prevLast.close ? "up" : "down");
      }
      syncLatestHud(deduped);
      onLivePriceRef.current?.(nextLast.close);
      setStreamBadge(isMarketOpen ? "idx_delayed" : "closed");
    };

    const boot = async () => {
      setLoading(true);
      setErrorMsg(null);
      setStreamBadge("connecting");

      try {
        if (type === "crypto") {
          const res = await fetch(
            `/api/crypto/${encodeURIComponent(cleanSymbol)}/chart?interval=${interval}&limit=500`,
            { cache: "no-store", signal: ctrl.signal }
          );
          if (!res.ok) {
            const j = await res.json().catch(() => null);
            throw new Error(j?.error || "Gagal memuat candlestick kripto");
          }
          const json: CryptoChartResponse = await res.json();
          if (!active) return;
          candlesRef.current = json.candles;
          setActivePair(json.pair);
          renderAllSeries(json.candles, scaleRef.current, currencyRef.current, chartStyleRef.current, indicatorsRef.current, interval, true);
          syncLatestHud(json.candles);
          const last = json.candles[json.candles.length - 1];
          if (last) onLivePriceRef.current?.(last.close);

          const provider: CryptoWsProvider = json.wsProvider;
          if (provider === "binance") connectBinanceWs(json.pair, 0);
          else if (provider === "bybit") connectBybitWs(json.pair);
          else startCryptoPolling(json.pair);
        } else {
          await loadIdxCandles(false);
          const pollMs = isMarketOpen ? 15_000 : 60_000;
          pollTimer = setInterval(() => {
            if (active && !document.hidden) {
              void loadIdxCandles(true).catch(() => {});
            }
          }, pollMs);
        }
      } catch (err) {
        if (!active || ctrl.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : "Gagal memuat data candlestick");
        setStreamBadge("error");
      } finally {
        if (active) setLoading(false);
      }
    };

    void boot();

    return () => {
      active = false;
      ctrl.abort();
      if (ws) {
        try { ws.close(); } catch {}
      }
      if (pingTimer) clearInterval(pingTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (flashTimer) clearTimeout(flashTimer);
    };
  }, [cleanSymbol, type, interval, isMarketOpen, renderAllSeries, syncAllIndicators, getIndicatorSnapshotAt]);

  // ── Coordinate Projection Helpers (with Magnet Snap to Candle OHLC!) ──
  const screenToChartPoint = useCallback((x: number, y: number): { t: number; p: number } | null => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    const arr = candlesRef.current;
    if (!chart || !series || arr.length === 0) return null;

    const rawPrice = series.coordinateToPrice(y);
    if (rawPrice === null || !Number.isFinite(rawPrice)) return null;
    let basePrice = Number(rawPrice) / scaleRef.current;

    const rawTime = chart.timeScale().coordinateToTime(x);
    let timeSec: number | null = rawTime !== null ? Number(rawTime) : null;

    if (timeSec === null) {
      const logical = chart.timeScale().coordinateToLogical(x);
      if (logical === null) return null;
      const stepSec = intervalToSeconds(intervalRef.current);
      const lastIdx = arr.length - 1;
      const clampedIdx = Math.max(0, Math.min(lastIdx, Math.round(logical)));
      const deltaBars = logical - clampedIdx;
      timeSec = Math.round(arr[clampedIdx].time + deltaBars * stepSec);
    } else if (magnetRef.current) {
      // Snap drawing anchor to nearest OHLC value on that candle when Magnet mode is ON (exact TradingView feel!)
      const candle = arr.find((c) => c.time === timeSec);
      if (candle) {
        const candidates = [candle.high, candle.low, candle.open, candle.close];
        let best = basePrice;
        let minDist = Infinity;
        for (const cand of candidates) {
          const cy = series.priceToCoordinate(cand * scaleRef.current);
          if (cy !== null) {
            const dist = Math.abs(Number(cy) - y);
            if (dist < minDist && dist <= 22) {
              minDist = dist;
              best = cand;
            }
          }
        }
        basePrice = best;
      }
    }

    return { t: timeSec, p: basePrice };
  }, []);

  const chartPointToScreen = useCallback((t: number, p: number): { x: number; y: number } | null => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    const arr = candlesRef.current;
    if (!chart || !series || arr.length === 0) return null;

    const y = series.priceToCoordinate(p * scaleRef.current);
    if (y === null || !Number.isFinite(y)) return null;

    let x = chart.timeScale().timeToCoordinate(t as UTCTimestamp);
    if (x === null) {
      const stepSec = intervalToSeconds(intervalRef.current);
      let logical: number;
      if (t <= arr[0].time) {
        logical = (t - arr[0].time) / stepSec;
      } else if (t >= arr[arr.length - 1].time) {
        logical = arr.length - 1 + (t - arr[arr.length - 1].time) / stepSec;
      } else {
        let lo = 0;
        let hi = arr.length - 1;
        while (lo < hi - 1) {
          const mid = (lo + hi) >> 1;
          if (arr[mid].time <= t) lo = mid;
          else hi = mid;
        }
        const span = arr[hi].time - arr[lo].time || 1;
        logical = lo + (t - arr[lo].time) / span;
      }
      x = chart.timeScale().logicalToCoordinate(logical as never);
    }
    if (x === null || !Number.isFinite(x)) return null;
    return { x: Number(x), y: Number(y) };
  }, []);

  // Shift+Click quick measure shortcut on chart canvas (TradingView signature shortcut)
  const handleHostClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool === "cursor" && e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const pt = screenToChartPoint(e.clientX - rect.left, e.clientY - rect.top);
      if (pt) {
        setActiveTool("measure");
        setDraftStart(pt);
        setDraftHover(pt);
      }
    }
  };

  const handleOverlayClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (activeTool === "cursor") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = screenToChartPoint(e.clientX - rect.left, e.clientY - rect.top);
    if (!pt) return;

    if (activeTool === "hline") {
      saveDrawings([
        ...drawings,
        {
          id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          tool: "hline",
          p1: pt.p,
          color: TOOL_COLORS.hline,
        },
      ]);
      setActiveTool("cursor");
      return;
    }

    if (!draftStart) {
      setDraftStart(pt);
      setDraftHover(pt);
    } else {
      saveDrawings([
        ...drawings,
        {
          id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          tool: activeTool,
          t1: draftStart.t,
          p1: draftStart.p,
          t2: pt.t,
          p2: pt.p,
          color: TOOL_COLORS[activeTool],
        },
      ]);
      setDraftStart(null);
      setDraftHover(null);
      setActiveTool("cursor");
    }
  };

  const handleOverlayMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (activeTool === "cursor") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = screenToChartPoint(e.clientX - rect.left, e.clientY - rect.top);
    if (pt) setDraftHover(pt);
  };

  // Bottom-center TradingView zoom/pan controls
  const zoomByFactor = (factor: number) => {
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const nextSpan = Math.max(12, Math.min(800, span * factor));
    const delta = nextSpan - span;
    ts.setVisibleLogicalRange({
      from: range.from - delta * 0.8,
      to: range.to + delta * 0.2,
    });
  };

  const scrollByBars = (deltaBars: number) => {
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    ts.setVisibleLogicalRange({
      from: range.from + deltaBars,
      to: range.to + deltaBars,
    });
  };

  const handleDateRangeClick = (preset: (typeof DATE_RANGES)[number]) => {
    setActiveRangePreset(preset.id);
    if (interval === preset.bestTf) {
      applyVisibleRangePreset(preset.days);
    } else {
      pendingRangeDaysRef.current = preset.days;
      setIntervalState(preset.bestTf);
    }
  };

  const handleScreenshot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      const canvas = chart.takeScreenshot();
      const link = document.createElement("a");
      link.download = `Investara_${cleanSymbol}_${interval}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch {}
  };

  // Project drawings into pure screen-coordinate state inside effect
  useEffect(() => {
    const items: (ChartDrawing & { isDraft?: boolean })[] = [...drawings];
    if (activeTool !== "cursor" && activeTool !== "hline" && draftStart && draftHover) {
      items.push({
        id: "__draft__",
        tool: activeTool,
        t1: draftStart.t,
        p1: draftStart.p,
        t2: draftHover.t,
        p2: draftHover.p,
        color: TOOL_COLORS[activeTool],
        isDraft: true,
      });
    }

    const lastTime = candlesRef.current[candlesRef.current.length - 1]?.time ?? 0;
    const next: ProjectedDrawing[] = [];

    for (const d of items) {
      if (d.tool === "hline") {
        const pt = chartPointToScreen(lastTime, d.p1);
        if (pt) {
          next.push({
            id: d.id,
            tool: "hline",
            y: pt.y,
            color: d.color,
            priceLabel: formatPriceLabel(d.p1 * scale, type, currency),
          });
        }
        continue;
      }

      const a = chartPointToScreen(d.t1, d.p1);
      const b = chartPointToScreen(d.t2, d.p2);
      if (!a || !b) continue;

      if (d.tool === "trendline" || d.tool === "ray") {
        next.push({ id: d.id, tool: d.tool, ax: a.x, ay: a.y, bx: b.x, by: b.y, color: d.color, isDraft: d.isDraft });
      } else if (d.tool === "fib") {
        const diffP = d.p2 - d.p1;
        const levels = FIB_LEVELS.flatMap((lvl) => {
          const priceAtLvl = d.p2 - diffP * lvl.ratio;
          const ptLvl = chartPointToScreen(d.t1, priceAtLvl);
          return ptLvl
            ? [{ label: lvl.label, color: lvl.color, y: ptLvl.y, priceLabel: formatPriceLabel(priceAtLvl * scale, type, currency) }]
            : [];
        });
        next.push({ id: d.id, tool: "fib", ax: a.x, ay: a.y, bx: b.x, by: b.y, levels, isDraft: d.isDraft });
      } else if (d.tool === "measure") {
        const deltaP = (d.p2 - d.p1) * scale;
        const deltaPct = d.p1 > 0 ? ((d.p2 - d.p1) / d.p1) * 100 : 0;
        const bars = Math.max(1, Math.round(Math.abs(d.t2 - d.t1) / intervalToSeconds(interval)));
        const isGain = deltaP >= 0;
        const labelTxt = `${isGain ? "+" : ""}${formatPriceLabel(deltaP, type, currency)} (${isGain ? "+" : ""}${deltaPct.toFixed(2)}%) · ${bars} bar`;
        next.push({ id: d.id, tool: "measure", ax: a.x, ay: a.y, bx: b.x, by: b.y, labelTxt, isGain });
      }
    }

    const raf = requestAnimationFrame(() => setProjectedDrawings(next));
    return () => cancelAnimationFrame(raf);
  }, [drawings, activeTool, draftStart, draftHover, projectionTick, scale, currency, interval, type, canvasBox, chartPointToScreen]);

  const intervals = type === "crypto" ? CRYPTO_INTERVALS : IDX_INTERVALS;
  const activeCandle = hud;
  const refBase = activeCandle ? (activeCandle.prevClose ?? activeCandle.open) : 0;
  const barDiff = activeCandle ? (activeCandle.close - refBase) * scale : 0;
  const barPct = activeCandle && refBase > 0 ? ((activeCandle.close - refBase) / refBase) * 100 : 0;
  const barUp = activeCandle ? activeCandle.close >= activeCandle.open : true;
  const candleRangePct =
    activeCandle && activeCandle.low > 0 ? ((activeCandle.high - activeCandle.low) / activeCandle.low) * 100 : 0;

  return (
    <div className="relative flex w-full flex-col select-none">
      {/* ── Top Pro Toolbar: Live Badge, Timeframes, Style, Indicators, Tooltip Toggle, Screenshot ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/70 bg-zinc-50/70 px-3.5 py-2 dark:border-white/10 dark:bg-white/[0.02]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-black tracking-wide ${
              streamBadge === "binance_ws" || streamBadge === "bybit_ws"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : streamBadge === "polling" || streamBadge === "idx_delayed"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                : streamBadge === "error"
                ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400"
                : "border-zinc-300 bg-zinc-200/70 text-zinc-600 dark:border-white/15 dark:bg-white/10 dark:text-zinc-300"
            }`}
          >
            <span className="relative flex h-1.5 w-1.5">
              {(streamBadge === "binance_ws" || streamBadge === "bybit_ws") && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              )}
              <span
                className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                  streamBadge === "binance_ws" || streamBadge === "bybit_ws"
                    ? "bg-emerald-500"
                    : streamBadge === "polling" || streamBadge === "idx_delayed"
                    ? "bg-amber-500"
                    : streamBadge === "error"
                    ? "bg-rose-500"
                    : "bg-zinc-400"
                }`}
              />
            </span>
            <span>
              {streamBadge === "binance_ws"
                ? `LIVE BINANCE WS · ${activePair}`
                : streamBadge === "bybit_ws"
                ? `LIVE BYBIT WS · ${activePair}`
                : streamBadge === "polling"
                ? `LIVE FEED · ${activePair}`
                : streamBadge === "idx_delayed"
                ? `BEI INTRADAY (DELAY ~15m)`
                : streamBadge === "closed"
                ? `PASAR TUTUP (CLOSING)`
                : streamBadge === "error"
                ? "OFFLINE"
                : "MEMUAT..."}
            </span>
          </span>

          {/* All Timeframes (1M - 1W) */}
          <div className="flex items-center gap-0.5 rounded-full ios-glass-subtle p-0.5 text-[11px]">
            {intervals.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => {
                  setActiveRangePreset(null);
                  setIntervalState(tf.id);
                }}
                className={`rounded-full px-2 py-0.5 font-bold transition ${
                  interval === tf.id
                    ? "bg-[#191919] text-white shadow-xs dark:bg-white dark:text-[#191919]"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Chart Style Switcher */}
          <div className="hidden md:flex items-center gap-0.5 rounded-full ios-glass-subtle p-0.5 text-[10.5px]">
            {(
              [
                { id: "candle", label: "🕯 Candle" },
                { id: "bar", label: "Bar" },
                { id: "area", label: "Area" },
                { id: "line", label: "Line" },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setChartStyle(st.id)}
                className={`rounded-full px-2 py-0.5 font-bold transition ${
                  chartStyle === st.id
                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Currency, Indicators, Hover Card Toggle, Fit, Screenshot */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {type === "crypto" && (
            <div className="flex items-center gap-0.5 rounded-full ios-glass-subtle p-0.5 text-[10.5px]">
              {(["USDT", "IDR"] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={`rounded-full px-2 py-0.5 font-bold transition ${
                    currency === cur
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                      : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          )}

          {/* Indicators Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowIndMenu((open) => !open)}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-200 transition"
            >
              <span>ƒx</span>
              <span>Indikator</span>
              <span className="rounded-full bg-violet-500/15 px-1.5 text-[9.5px] font-black text-violet-700 dark:text-violet-300">
                {Object.values(indicators).filter(Boolean).length}
              </span>
            </button>

            {showIndMenu && (
              <div className="absolute right-0 top-9 z-40 w-56 rounded-2xl border border-zinc-200 bg-white/95 p-3 shadow-2xl backdrop-blur-xl dark:border-white/15 dark:bg-zinc-900/95 space-y-2">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-1.5 dark:border-white/10">
                  <span className="text-[11px] font-extrabold text-zinc-900 dark:text-white">Indikator Teknikal</span>
                  <button
                    type="button"
                    onClick={() => setShowIndMenu(false)}
                    className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-white"
                  >
                    ✕
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {(
                    [
                      { key: "ema9", label: "EMA 9", dot: "bg-cyan-500" },
                      { key: "ma20", label: "MA 20", dot: "bg-violet-500" },
                      { key: "ma50", label: "MA 50", dot: "bg-blue-500" },
                      { key: "ma200", label: "MA 200", dot: "bg-orange-500" },
                      { key: "bb", label: "Bollinger", dot: "bg-sky-500" },
                      { key: "vwap", label: "VWAP", dot: "bg-amber-500" },
                      { key: "rsi", label: "RSI (14)", dot: "bg-pink-500" },
                      { key: "macd", label: "MACD", dot: "bg-indigo-500" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={indicators[item.key]}
                      onClick={() => setIndicators((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                      className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 text-left font-bold transition ${
                        indicators[item.key]
                          ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900"
                          : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-300"
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full shrink-0 ${item.dot}`} />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Toggle Auto Trade-Plan Overlay (Entry / TP1 / TP2 / SL) */}
          {tradePlan && (
            <button
              type="button"
              aria-pressed={showTradePlan}
              onClick={() => setShowTradePlan((v) => !v)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                showTradePlan
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200/80 bg-white text-zinc-500 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-400"
              }`}
              title="Tampilkan / sembunyikan garis otomatis Entry, TP1, TP2, dan Stop Loss di chart"
            >
              🎯 Plan Entry/TP/SL
            </button>
          )}

          {/* Toggle Floating Hover Tooltip Card */}
          <button
            type="button"
            aria-pressed={showFloatingTooltip}
            onClick={() => setShowFloatingTooltip((v) => !v)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
              showFloatingTooltip
                ? "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                : "border-zinc-200/80 bg-white text-zinc-500 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-400"
            }`}
            title="Tampilkan / sembunyikan kartu detail hover per candle"
          >
            💬 Detail Hover
          </button>

          <button
            type="button"
            onClick={() => {
              chartRef.current?.timeScale().fitContent();
              chartRef.current?.priceScale("right").applyOptions({ autoScale: true });
            }}
            className="rounded-full border border-zinc-200/80 bg-white px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-200 transition"
            title="Reset tampilan grafik (Alt+R)"
          >
            ↺ Reset
          </button>

          <button
            type="button"
            onClick={handleScreenshot}
            className="rounded-full border border-zinc-200/80 bg-white px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-200 transition"
            title="Unduh tangkapan layar grafik (PNG)"
          >
            📷
          </button>
        </div>
      </div>

      {/* ── Main Workspace: Left TradingView Drawing Bar + Interactive Canvas ── */}
      <div className="relative flex w-full flex-1" style={{ height: `${height}px`, minHeight: `${height}px` }}>
        {/* Left Vertical Drawing & Magnet Toolbar */}
        <aside
          aria-label="Alat gambar grafik"
          className="z-20 flex w-11 shrink-0 flex-col items-center gap-1 border-r border-zinc-200/70 bg-zinc-50/90 py-2 dark:border-white/10 dark:bg-[#16181f]"
        >
          {(
            [
              { id: "cursor", icon: "✛", label: "Crosshair / Geser Chart (ESC · Shift+Klik untuk Ukur)" },
              { id: "trendline", icon: "╱", label: "Trendline — Tarik Garis Tren 2 Titik (Alt+T)" },
              { id: "hline", icon: "━", label: "Horizontal Line — Support / Resistance (Alt+H)" },
              { id: "ray", icon: "↗", label: "Ray — Garis Sinar Tren Memanjang" },
              { id: "fib", icon: "≋", label: "Fibonacci Retracement 0%–100% (Alt+F)" },
              { id: "measure", icon: "📏", label: "Ukur Rentang Harga, % & Bar (Shift+Klik)" },
            ] as const
          ).map((tool) => (
            <button
              key={tool.id}
              type="button"
              title={tool.label}
              aria-pressed={activeTool === tool.id}
              onClick={() => {
                setActiveTool(tool.id);
                setDraftStart(null);
                setDraftHover(null);
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-xl text-sm font-bold transition ${
                activeTool === tool.id
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-zinc-600 hover:bg-zinc-200/80 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              {tool.icon}
            </button>
          ))}

          <div className="my-1 h-px w-6 bg-zinc-200 dark:bg-white/10" />

          {/* TradingView Magnet OHLC Mode */}
          <button
            type="button"
            aria-pressed={magnetMode}
            onClick={() => setMagnetMode((m) => !m)}
            title={magnetMode ? "Mode Magnet OHLC AKTIF (klik untuk matikan)" : "Aktifkan Mode Magnet (tempel crosshair & garis ke OHLC candle)"}
            className={`flex h-8 w-8 items-center justify-center rounded-xl text-sm font-bold transition ${
              magnetMode
                ? "bg-amber-500/20 text-amber-700 ring-1 ring-amber-500/50 dark:text-amber-300"
                : "text-zinc-500 hover:bg-zinc-200/80 dark:text-zinc-400 dark:hover:bg-white/10"
            }`}
          >
            🧲
          </button>

          <button
            type="button"
            disabled={drawings.length === 0}
            onClick={() => saveDrawings(drawings.slice(0, -1))}
            title="Undo — Hapus garis terakhir (Ctrl+Z)"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-sm font-bold text-zinc-600 hover:bg-zinc-200/80 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-white/10 transition"
          >
            ↩
          </button>

          <button
            type="button"
            disabled={drawings.length === 0}
            onClick={() => {
              saveDrawings([]);
              setDraftStart(null);
              setDraftHover(null);
            }}
            title="Hapus semua garis gambar"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-sm font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-35 dark:text-rose-400 dark:hover:bg-rose-950/50 transition"
          >
            🗑
          </button>

          {drawings.length > 0 && (
            <span className="mt-auto rounded-full bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-black text-blue-600 dark:text-blue-400">
              {drawings.length}
            </span>
          )}
        </aside>

        {/* Chart Area + TradingView Legend + Floating Candle Inspector + SVG Drawings */}
        <div
          className="group relative min-w-0 flex-1 overflow-hidden"
          onClickCapture={handleHostClickCapture}
        >
          <div ref={chartHostRef} className="h-full w-full" />

          {/* ── TradingView-Style Top-Left Live Legend Stack (Updates on EVERY hovered candle) ── */}
          {activeCandle && (
            <div className="pointer-events-none absolute left-3 top-2 z-10 flex max-w-[82%] flex-col gap-1">
              {/* Row 1: Symbol, OHLC, Change vs Prev Close, Volume, Countdown */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 shadow-2xs backdrop-blur-xs dark:bg-[#12141a]/85 dark:text-zinc-300 tabular-nums">
                <span className="font-black text-zinc-950 dark:text-white">
                  {cleanSymbol} · {interval.toUpperCase()}
                </span>
                {activeCandle.isHover && (
                  <span className="rounded bg-blue-500/15 px-1.5 py-0.2 text-[9px] font-black text-blue-700 dark:text-blue-300">
                    {formatWibFull(activeCandle.time, interval === "1d" || interval === "1w")}
                  </span>
                )}
                <span>
                  O <strong className={barUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>{formatPriceLabel(activeCandle.open * scale, type, currency)}</strong>
                </span>
                <span>
                  H <strong className={barUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>{formatPriceLabel(activeCandle.high * scale, type, currency)}</strong>
                </span>
                <span>
                  L <strong className={barUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>{formatPriceLabel(activeCandle.low * scale, type, currency)}</strong>
                </span>
                <span
                  className={`rounded px-1 transition-colors duration-300 ${
                    tickFlash === "up" ? "bg-emerald-500/20" : tickFlash === "down" ? "bg-rose-500/20" : ""
                  }`}
                >
                  C <strong className={barUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>{formatPriceLabel(activeCandle.close * scale, type, currency)}</strong>
                </span>
                <span className={`font-bold ${barDiff >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}`}>
                  {barDiff >= 0 ? "+" : ""}
                  {formatPriceLabel(barDiff, type, currency)} ({barPct >= 0 ? "+" : ""}
                  {barPct.toFixed(2)}%)
                </span>
                <span className="text-zinc-500 dark:text-zinc-400">
                  Vol <strong className="text-zinc-800 dark:text-zinc-200">{formatCompactVolume(activeCandle.volume)}</strong>
                </span>
                {countdownText && !activeCandle.isHover && (
                  <span className="rounded bg-zinc-200/80 px-1.5 text-[10px] font-bold text-zinc-700 dark:bg-white/10 dark:text-zinc-300">
                    ⏱ {countdownText}
                  </span>
                )}
              </div>

              {/* Row 2: Live Indicator Readings at Hovered Candle (with click-to-close ×) */}
              <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 text-[10px] font-bold tabular-nums">
                {indicators.ema9 && activeCandle.ind.ema9 !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-cyan-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-cyan-400">
                    EMA9 {formatPriceLabel(activeCandle.ind.ema9, type, currency)}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, ema9: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
                {indicators.ma20 && activeCandle.ind.ma20 !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-violet-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-violet-400">
                    MA20 {formatPriceLabel(activeCandle.ind.ma20, type, currency)}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, ma20: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
                {indicators.ma50 && activeCandle.ind.ma50 !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-blue-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-blue-400">
                    MA50 {formatPriceLabel(activeCandle.ind.ma50, type, currency)}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, ma50: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
                {indicators.ma200 && activeCandle.ind.ma200 !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-orange-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-orange-400">
                    MA200 {formatPriceLabel(activeCandle.ind.ma200, type, currency)}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, ma200: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
                {indicators.bb && activeCandle.ind.bbUpper !== null && activeCandle.ind.bbLower !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-sky-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-sky-400">
                    BB {formatPriceLabel(activeCandle.ind.bbUpper, type, currency)} / {formatPriceLabel(activeCandle.ind.bbLower, type, currency)}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, bb: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
                {indicators.vwap && activeCandle.ind.vwap !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-amber-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-amber-400">
                    VWAP {formatPriceLabel(activeCandle.ind.vwap, type, currency)}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, vwap: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
                {indicators.rsi && activeCandle.ind.rsi !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-pink-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-pink-400">
                    RSI(14) {activeCandle.ind.rsi.toFixed(1)}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, rsi: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
                {indicators.macd && activeCandle.ind.macd !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-1.5 py-0.5 text-indigo-600 backdrop-blur-xs dark:bg-[#12141a]/80 dark:text-indigo-400">
                    MACD {activeCandle.ind.macd.toFixed(2)}{activeCandle.ind.signal !== null ? ` / ${activeCandle.ind.signal.toFixed(2)}` : ""}
                    <button type="button" onClick={() => setIndicators((p) => ({ ...p, macd: false }))} className="opacity-60 hover:opacity-100">×</button>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* ── Smart Floating Candle Hover Tooltip Card (Follows Every Hovered Candle!) ── */}
          {showFloatingTooltip && activeTool === "cursor" && activeCandle?.isHover && activeCandle.point && (() => {
            const cardW = 248;
            const cardH = 215;
            const isRightHalf = activeCandle.point.x > canvasBox.width * 0.55;
            const leftPos = isRightHalf
              ? Math.max(10, activeCandle.point.x - cardW - 18)
              : Math.min(Math.max(10, canvasBox.width - cardW - 80), activeCandle.point.x + 18);
            const topPos = Math.max(58, Math.min(canvasBox.height - cardH - 38, activeCandle.point.y - 45));
            const turnover = activeCandle.volume * activeCandle.close * scale;

            return (
              <div
                className="pointer-events-none absolute z-30 w-[248px] rounded-2xl border border-zinc-200/90 bg-white/95 p-3 shadow-2xl backdrop-blur-md dark:border-white/15 dark:bg-[#171921]/95 text-[11px] transition-[left,top] duration-75"
                style={{ left: `${leftPos}px`, top: `${topPos}px` }}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-zinc-200/70 pb-1.5 dark:border-white/10">
                  <span className="font-extrabold text-zinc-900 dark:text-white truncate">
                    {formatWibFull(activeCandle.time, interval === "1d" || interval === "1w")}
                  </span>
                  <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] font-black text-white dark:bg-white dark:text-zinc-900">
                    {interval.toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Open</span>
                    <strong className="text-zinc-800 dark:text-zinc-100">{formatPriceLabel(activeCandle.open * scale, type, currency)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">High</span>
                    <strong className="text-emerald-600 dark:text-emerald-400">{formatPriceLabel(activeCandle.high * scale, type, currency)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Low</span>
                    <strong className="text-rose-500">{formatPriceLabel(activeCandle.low * scale, type, currency)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Close</span>
                    <strong className={barUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>
                      {formatPriceLabel(activeCandle.close * scale, type, currency)}
                    </strong>
                  </div>
                </div>

                <div className="mt-1.5 space-y-1 border-t border-zinc-100 pt-1.5 tabular-nums dark:border-white/10">
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Perubahan</span>
                    <strong className={barDiff >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>
                      {barDiff >= 0 ? "▲ +" : "▼ "}
                      {formatPriceLabel(Math.abs(barDiff), type, currency)} ({barPct >= 0 ? "+" : ""}
                      {barPct.toFixed(2)}%)
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Rentang (H–L)</span>
                    <strong className="text-zinc-700 dark:text-zinc-200">{candleRangePct.toFixed(2)}%</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Volume</span>
                    <strong className="text-zinc-800 dark:text-zinc-100">{formatCompactVolume(activeCandle.volume)}</strong>
                  </div>
                  {turnover > 0 && type !== "index" && (
                    <div className="flex justify-between">
                      <span className="text-zinc-400">Nilai Transaksi</span>
                      <strong className="text-zinc-700 dark:text-zinc-300">
                        {type === "stock" || currency === "IDR"
                          ? `Rp ${formatCompactVolume(turnover)}`
                          : `$${formatCompactVolume(turnover)}`}
                      </strong>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Active Drawing Instruction Banner */}
          {activeTool !== "cursor" && (
            <div className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 rounded-full bg-blue-600 px-3.5 py-1 text-[11px] font-bold text-white shadow-lg">
              {activeTool === "hline"
                ? "━ Klik di level harga untuk memasang Garis Support / Resistance (ESC batal)"
                : !draftStart
                ? `Klik titik awal untuk ${activeTool === "trendline" ? "Trendline" : activeTool === "ray" ? "Ray" : activeTool === "fib" ? "Fibonacci" : "Pengukur %"} (ESC batal)`
                : "Klik titik kedua untuk mengunci gambar (ESC batal)"}
            </div>
          )}

          {/* Synchronized SVG Drawing Overlay */}
          <svg
            width={canvasBox.width}
            height={canvasBox.height}
            onClick={handleOverlayClick}
            onMouseMove={handleOverlayMouseMove}
            className={`absolute inset-0 z-20 h-full w-full ${
              activeTool === "cursor" ? "pointer-events-none" : "pointer-events-auto cursor-crosshair"
            }`}
          >
            {projectedDrawings.map((d) => {
              if (d.tool === "hline") {
                return (
                  <g key={d.id}>
                    <line x1={0} y1={d.y} x2={canvasBox.width} y2={d.y} stroke={d.color} strokeWidth={1.6} strokeDasharray="6 4" />
                    <rect x={canvasBox.width - 108} y={d.y - 10} width={104} height={20} rx={4} fill={d.color} />
                    <text x={canvasBox.width - 56} y={d.y + 4} textAnchor="middle" fill="#ffffff" fontSize={10} fontWeight="bold">
                      {d.priceLabel}
                    </text>
                  </g>
                );
              }

              if (d.tool === "trendline") {
                return (
                  <g key={d.id} opacity={d.isDraft ? 0.8 : 1}>
                    <line x1={d.ax} y1={d.ay} x2={d.bx} y2={d.by} stroke={d.color} strokeWidth={2} />
                    <circle cx={d.ax} cy={d.ay} r={3.5} fill="#fff" stroke={d.color} strokeWidth={2} />
                    <circle cx={d.bx} cy={d.by} r={3.5} fill="#fff" stroke={d.color} strokeWidth={2} />
                  </g>
                );
              }

              if (d.tool === "ray") {
                const dx = d.bx - d.ax;
                const dy = d.by - d.ay;
                const len = Math.hypot(dx, dy) || 1;
                const ext = Math.max(canvasBox.width, canvasBox.height) * 2;
                return (
                  <g key={d.id} opacity={d.isDraft ? 0.8 : 1}>
                    <line x1={d.ax} y1={d.ay} x2={d.ax + (dx / len) * ext} y2={d.ay + (dy / len) * ext} stroke={d.color} strokeWidth={2} />
                    <circle cx={d.ax} cy={d.ay} r={3.5} fill="#fff" stroke={d.color} strokeWidth={2} />
                    <circle cx={d.bx} cy={d.by} r={3.5} fill="#fff" stroke={d.color} strokeWidth={2} />
                  </g>
                );
              }

              if (d.tool === "fib") {
                const minX = Math.min(d.ax, d.bx);
                const maxX = Math.max(d.ax, d.bx);
                const spanX = Math.max(80, maxX - minX);
                return (
                  <g key={d.id} opacity={d.isDraft ? 0.8 : 0.95}>
                    <line x1={d.ax} y1={d.ay} x2={d.bx} y2={d.by} stroke="#a1a1aa" strokeWidth={1} strokeDasharray="3 3" />
                    {d.levels.map((lvl) => (
                      <g key={lvl.label}>
                        <line x1={minX} y1={lvl.y} x2={minX + spanX} y2={lvl.y} stroke={lvl.color} strokeWidth={1.3} />
                        <text x={minX + 4} y={lvl.y - 3} fill={lvl.color} fontSize={10} fontWeight="bold">
                          {lvl.label} ({lvl.priceLabel})
                        </text>
                      </g>
                    ))}
                  </g>
                );
              }

              if (d.tool === "measure") {
                const minX = Math.min(d.ax, d.bx);
                const minY = Math.min(d.ay, d.by);
                const boxW = Math.max(2, Math.abs(d.bx - d.ax));
                const boxH = Math.max(2, Math.abs(d.by - d.ay));
                const fillClr = d.isGain ? "rgba(16, 185, 129, 0.16)" : "rgba(244, 63, 94, 0.16)";
                const strokeClr = d.isGain ? "#10b981" : "#f43f5e";
                return (
                  <g key={d.id}>
                    <rect x={minX} y={minY} width={boxW} height={boxH} fill={fillClr} stroke={strokeClr} strokeWidth={1.4} />
                    <rect x={minX} y={Math.max(4, minY - 24)} width={Math.max(165, d.labelTxt.length * 6.3)} height={20} rx={5} fill={strokeClr} />
                    <text x={minX + 8} y={Math.max(17, minY - 10)} fill="#ffffff" fontSize={10.5} fontWeight="bold">
                      {d.labelTxt}
                    </text>
                  </g>
                );
              }

              return null;
            })}
          </svg>

          {/* ── TradingView Floating Bottom-Center Zoom/Pan Controls (Appears on Hover) ── */}
          <div className="pointer-events-auto absolute bottom-9 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-zinc-200/80 bg-white/90 px-1.5 py-1 opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-200 group-hover:opacity-100 dark:border-white/10 dark:bg-zinc-900/90">
            <button
              type="button"
              onClick={() => zoomByFactor(1.3)}
              title="Zoom Out (−)"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-xs font-extrabold text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => zoomByFactor(0.75)}
              title="Zoom In (+)"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-xs font-extrabold text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              +
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-zinc-300 dark:bg-white/15" />
            <button
              type="button"
              onClick={() => scrollByBars(-20)}
              title="Geser ke kiri (masa lalu)"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              ◀
            </button>
            <button
              type="button"
              onClick={() => scrollByBars(20)}
              title="Geser ke kanan (terkini)"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              ▶
            </button>
            <button
              type="button"
              onClick={() => {
                chartRef.current?.timeScale().fitContent();
                chartRef.current?.priceScale("right").applyOptions({ autoScale: true });
              }}
              title="Reset Grafik (Alt+R)"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-xs font-bold text-zinc-700 hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-white/10"
            >
              ↺
            </button>
          </div>

          {/* ── TradingView Floating "Jump to Latest [»]" Button when Scrolled into Past ── */}
          {isScrolledBack && (
            <button
              type="button"
              onClick={() => chartRef.current?.timeScale().scrollToRealTime()}
              title="Lompat kembali ke candle terkini"
              className="absolute bottom-9 right-20 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-white text-sm font-black text-zinc-800 shadow-lg hover:bg-zinc-100 dark:border-white/15 dark:bg-zinc-800 dark:text-white dark:hover:bg-zinc-700 transition"
            >
              »
            </button>
          )}

          {loading && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-white/75 backdrop-blur-xs dark:bg-[#12141a]/75">
              <div className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 py-2 text-xs font-bold text-zinc-700 shadow-md dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-200">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
                <span>Memuat candlestick {cleanSymbol} ({interval.toUpperCase()})...</span>
              </div>
            </div>
          )}

          {errorMsg && !loading && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-white/90 p-6 text-center dark:bg-[#12141a]/90">
              <div className="max-w-sm space-y-2">
                <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{errorMsg}</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Coba pilih timeframe lain atau beralih ke tab <strong>TradingView Embed</strong> di atas.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── TradingView Bottom Footer Bar: Date Range Presets (1H–Semua) + Live WIB Clock + Auto/Log/% ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 bg-zinc-50/80 px-3.5 py-1.5 text-[11px] dark:border-white/10 dark:bg-[#16181f]">
        <div className="flex flex-wrap items-center gap-1">
          {DATE_RANGES.map((dr) => (
            <button
              key={dr.id}
              type="button"
              onClick={() => handleDateRangeClick(dr)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                activeRangePreset === dr.id
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                  : "text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              {dr.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
          <span className="hidden lg:inline text-[10px] text-zinc-400">
            Shift+Klik: Ukur · Alt+H: Garis H · Alt+T: Tren · Ctrl+Z: Undo
          </span>
          <span className="tabular-nums font-bold text-zinc-700 dark:text-zinc-300">{wibClock} (UTC+7)</span>
          <div className="flex items-center gap-0.5 rounded-md border border-zinc-200/80 bg-white p-0.5 text-[10px] font-bold dark:border-white/10 dark:bg-zinc-900">
            {(
              [
                { id: "normal", label: "Auto" },
                { id: "log", label: "Log" },
                { id: "pct", label: "%" },
              ] as const
            ).map((sm) => (
              <button
                key={sm.id}
                type="button"
                onClick={() => setScaleMode(sm.id)}
                className={`rounded px-1.5 py-0.5 transition ${
                  scaleMode === sm.id
                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                    : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                {sm.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
