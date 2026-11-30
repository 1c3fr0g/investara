"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  normalizeBinancePair,
  type BinanceCandle,
  type BinanceInterval,
  type CryptoChartResponse,
  type CryptoChartSource,
} from "@/lib/binanceChart";
import { USD_TO_IDR } from "@/lib/cryptoCurrency";
import {
  calculateBollingerBandsSeries,
  calculateEMASeries,
  calculateVWAPSeries,
} from "@/lib/technical";

interface BinanceRealtimeChartProps {
  symbol: string;
  height?: number;
  theme?: "dark" | "light";
  defaultInterval?: BinanceInterval;
  onLivePrice?: (priceUsd: number) => void;
}

type StreamState = "connecting" | "ws_live" | "polling" | "error";

type IndicatorState = {
  ema9: boolean;
  ma20: boolean;
  bb: boolean;
  vwap: boolean;
};

type HudSnapshot = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isHover: boolean;
};

const INTERVALS: { id: BinanceInterval; label: string }[] = [
  { id: "1m", label: "1M" },
  { id: "5m", label: "5M" },
  { id: "15m", label: "15M" },
  { id: "1h", label: "1H" },
  { id: "4h", label: "4H" },
  { id: "1d", label: "1D" },
  { id: "1w", label: "1W" },
];

const WS_HOSTS = [
  "wss://data-stream.binance.vision/ws",
  "wss://stream.binance.com:9443/ws",
];

function formatCryptoPrice(val: number, currency: "USDT" | "IDR"): string {
  if (!Number.isFinite(val)) return "-";
  if (currency === "IDR") {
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

function formatWibTime(epochSec: number, isDaily: boolean): string {
  const d = new Date(epochSec * 1000);
  return d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: isDaily ? "numeric" : undefined,
    hour: isDaily ? undefined : "2-digit",
    minute: isDaily ? undefined : "2-digit",
  }) + (isDaily ? "" : " WIB");
}

function getPricePrecision(samplePrice: number, currency: "USDT" | "IDR"): { precision: number; minMove: number } {
  if (currency === "IDR") {
    if (samplePrice >= 100) return { precision: 0, minMove: 1 };
    return { precision: 2, minMove: 0.01 };
  }
  if (samplePrice >= 1000) return { precision: 2, minMove: 0.01 };
  if (samplePrice >= 1) return { precision: 4, minMove: 0.0001 };
  if (samplePrice >= 0.01) return { precision: 5, minMove: 0.00001 };
  return { precision: 7, minMove: 0.0000001 };
}

export function BinanceRealtimeChart({
  symbol,
  height = 560,
  theme = "light",
  defaultInterval = "15m",
  onLivePrice,
}: BinanceRealtimeChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const ema9SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const ma20SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vwapSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);

  const candlesDataRef = useRef<BinanceCandle[]>([]);
  const onLivePriceRef = useRef(onLivePrice);

  const [interval, setIntervalState] = useState<BinanceInterval>(defaultInterval);
  const [currency, setCurrency] = useState<"USDT" | "IDR">("USDT");
  const [streamState, setStreamState] = useState<StreamState>("connecting");
  const [dataSource, setDataSource] = useState<CryptoChartSource>("binance");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [tickFlash, setTickFlash] = useState<"up" | "down" | null>(null);
  const [indicators, setIndicators] = useState<IndicatorState>({
    ema9: true,
    ma20: true,
    bb: false,
    vwap: false,
  });

  const { symbol: cleanSymbol, pair } = normalizeBinancePair(symbol);
  const mult = currency === "IDR" ? USD_TO_IDR : 1;
  const multRef = useRef(mult);
  const indicatorsRef = useRef(indicators);

  useEffect(() => {
    onLivePriceRef.current = onLivePrice;
    multRef.current = mult;
    indicatorsRef.current = indicators;
  }, [onLivePrice, mult, indicators]);

  // Helper: sync technical overlay series from current candles
  const syncOverlays = (
    rawCandles: BinanceCandle[],
    scale: number,
    flags: IndicatorState,
    currentInterval: BinanceInterval
  ) => {
    const closes = rawCandles.map((c) => c.close * scale);

    if (ema9SeriesRef.current) {
      if (flags.ema9) {
        const ema9 = calculateEMASeries(closes, 9);
        ema9SeriesRef.current.setData(
          rawCandles.flatMap((c, i) =>
            ema9[i] !== null ? [{ time: c.time as UTCTimestamp, value: ema9[i]! }] : []
          )
        );
      } else {
        ema9SeriesRef.current.setData([]);
      }
    }

    if (ma20SeriesRef.current) {
      if (flags.ma20) {
        const data: { time: UTCTimestamp; value: number }[] = [];
        let sum = 0;
        for (let i = 0; i < closes.length; i++) {
          sum += closes[i];
          if (i >= 20) sum -= closes[i - 20];
          if (i >= 19) data.push({ time: rawCandles[i].time as UTCTimestamp, value: sum / 20 });
        }
        ma20SeriesRef.current.setData(data);
      } else {
        ma20SeriesRef.current.setData([]);
      }
    }

    if (bbUpperSeriesRef.current && bbLowerSeriesRef.current) {
      if (flags.bb) {
        const bb = calculateBollingerBandsSeries(closes, 20, 2);
        bbUpperSeriesRef.current.setData(
          rawCandles.flatMap((c, i) =>
            bb[i].upper !== null ? [{ time: c.time as UTCTimestamp, value: bb[i].upper! }] : []
          )
        );
        bbLowerSeriesRef.current.setData(
          rawCandles.flatMap((c, i) =>
            bb[i].lower !== null ? [{ time: c.time as UTCTimestamp, value: bb[i].lower! }] : []
          )
        );
      } else {
        bbUpperSeriesRef.current.setData([]);
        bbLowerSeriesRef.current.setData([]);
      }
    }

    if (vwapSeriesRef.current) {
      if (flags.vwap) {
        const vwap = calculateVWAPSeries(
          rawCandles.map((c) => ({
            time: c.time * 1000,
            high: c.high * scale,
            low: c.low * scale,
            close: c.close * scale,
            volume: c.volume,
          })),
          currentInterval !== "1d" && currentInterval !== "1w"
        );
        vwapSeriesRef.current.setData(
          rawCandles.flatMap((c, i) =>
            vwap[i] !== null ? [{ time: c.time as UTCTimestamp, value: vwap[i]! }] : []
          )
        );
      } else {
        vwapSeriesRef.current.setData([]);
      }
    }
  };

  // Helper: render full dataset into chart series
  const renderFullSeries = (
    rawCandles: BinanceCandle[],
    scale: number,
    cur: "USDT" | "IDR",
    flags: IndicatorState,
    currentInterval: BinanceInterval,
    fitContent = false
  ) => {
    const cSeries = candleSeriesRef.current;
    const vSeries = volumeSeriesRef.current;
    if (!cSeries || !vSeries || rawCandles.length === 0) return;

    const latest = rawCandles[rawCandles.length - 1];
    const pf = getPricePrecision(latest.close * scale, cur);
    cSeries.applyOptions({
      priceFormat: { type: "price", precision: pf.precision, minMove: pf.minMove },
    });

    cSeries.setData(
      rawCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open * scale,
        high: c.high * scale,
        low: c.low * scale,
        close: c.close * scale,
      }))
    );

    vSeries.setData(
      rawCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? "rgba(34, 197, 94, 0.35)" : "rgba(251, 103, 103, 0.35)",
      }))
    );

    syncOverlays(rawCandles, scale, flags, currentInterval);

    if (fitContent && chartRef.current) {
      const visibleBars = Math.min(rawCandles.length, 90);
      chartRef.current.timeScale().setVisibleLogicalRange({
        from: Math.max(0, rawCandles.length - visibleBars),
        to: rawCandles.length + 4,
      });
    }
  };

  // 1. Initialize TradingView Lightweight Charts instance
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const isDark = theme === "dark";
    const chart = createChart(container, {
      width: container.clientWidth || 720,
      height,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? "#12141a" : "#ffffff" },
        textColor: isDark ? "#a1a1aa" : "#52525b",
        fontFamily: "Satoshi, -apple-system, BlinkMacSystemFont, sans-serif",
      },
      grid: {
        vertLines: { color: isDark ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.045)" },
        horzLines: { color: isDark ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.045)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { labelBackgroundColor: isDark ? "#27272a" : "#18181b" },
        horzLine: { labelBackgroundColor: isDark ? "#27272a" : "#18181b" },
      },
      rightPriceScale: {
        borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
      },
      localization: {
        locale: "id-ID",
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#22C55E",
      downColor: "#FB6767",
      borderVisible: false,
      wickUpColor: "#22C55E",
      wickDownColor: "#FB6767",
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    const ema9Series = chart.addSeries(LineSeries, {
      color: "#06b6d4",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const ma20Series = chart.addSeries(LineSeries, {
      color: "#8b5cf6",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const bbUpperSeries = chart.addSeries(LineSeries, {
      color: "rgba(14, 165, 233, 0.7)",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const bbLowerSeries = chart.addSeries(LineSeries, {
      color: "rgba(14, 165, 233, 0.7)",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const vwapSeries = chart.addSeries(LineSeries, {
      color: "#f59e0b",
      lineWidth: 2,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    ema9SeriesRef.current = ema9Series;
    ma20SeriesRef.current = ma20Series;
    bbUpperSeriesRef.current = bbUpperSeries;
    bbLowerSeriesRef.current = bbLowerSeries;
    vwapSeriesRef.current = vwapSeries;

    // Crosshair hover HUD sync
    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData.size) {
        const last = candlesDataRef.current[candlesDataRef.current.length - 1];
        if (last) {
          setHud({ ...last, isHover: false });
        }
        return;
      }
      const t = Number(param.time);
      const found = candlesDataRef.current.find((c) => c.time === t);
      if (found) {
        setHud({ ...found, isHover: true });
      }
    });

    // ResizeObserver for crisp layout
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 0) {
        chart.applyOptions({ width: Math.floor(w) });
      }
    });
    ro.observe(container);

    // Re-populate existing candles if theme rebuilt the chart
    if (candlesDataRef.current.length > 0) {
      renderFullSeries(candlesDataRef.current, multRef.current, currency, indicatorsRef.current, interval, false);
    }

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema9SeriesRef.current = null;
      ma20SeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      vwapSeriesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  // Update chart height dynamically without destroying chart state
  useEffect(() => {
    chartRef.current?.applyOptions({ height });
  }, [height]);

  // Re-scale series when switching USDT <-> IDR or toggling indicators
  useEffect(() => {
    if (candlesDataRef.current.length > 0) {
      renderFullSeries(candlesDataRef.current, mult, currency, indicators, interval, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency, indicators]);

  // 2. Fetch Binance Historical Klines + Connect Real-Time Binance WebSocket
  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    let ws: WebSocket | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let flashTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerFlash = (dir: "up" | "down") => {
      setTickFlash(dir);
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        if (active) setTickFlash(null);
      }, 650);
    };

    const startPollingFallback = () => {
      if (!active || pollTimer) return;
      setStreamState("polling");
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
          const prevLast = candlesDataRef.current[candlesDataRef.current.length - 1];
          const nextLast = json.candles[json.candles.length - 1];
          candlesDataRef.current = json.candles;
          renderFullSeries(json.candles, multRef.current, currency, indicatorsRef.current, interval, false);
          if (prevLast && nextLast && nextLast.close !== prevLast.close) {
            triggerFlash(nextLast.close > prevLast.close ? "up" : "down");
          }
          if (nextLast) {
            setHud((prev) => (prev?.isHover ? prev : { ...nextLast, isHover: false }));
            onLivePriceRef.current?.(nextLast.close);
          }
        } catch {
          // Ignore transient polling error
        }
      }, 5_000);
    };

    const connectWebSocket = (hostIndex = 0) => {
      if (!active) return;
      if (hostIndex >= WS_HOSTS.length || typeof WebSocket === "undefined") {
        startPollingFallback();
        return;
      }

      const wsUrl = `${WS_HOSTS[hostIndex]}/${pair.toLowerCase()}@kline_${interval}`;
      let opened = false;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        connectWebSocket(hostIndex + 1);
        return;
      }

      const openTimeout = setTimeout(() => {
        if (!opened && ws) {
          try {
            ws.close();
          } catch {}
        }
      }, 4_500);

      ws.onopen = () => {
        opened = true;
        clearTimeout(openTimeout);
        if (active) setStreamState("ws_live");
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(event.data as string);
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
          if (!Number.isFinite(tick.close) || tick.close <= 0) return;

          const arr = candlesDataRef.current;
          const prevClose = arr[arr.length - 1]?.close;
          if (arr.length > 0 && arr[arr.length - 1].time === tick.time) {
            arr[arr.length - 1] = tick;
          } else if (arr.length === 0 || tick.time > arr[arr.length - 1].time) {
            arr.push(tick);
            if (arr.length > 1000) arr.shift();
          } else {
            return;
          }

          const s = multRef.current;
          candleSeriesRef.current?.update({
            time: tick.time as UTCTimestamp,
            open: tick.open * s,
            high: tick.high * s,
            low: tick.low * s,
            close: tick.close * s,
          });
          volumeSeriesRef.current?.update({
            time: tick.time as UTCTimestamp,
            value: tick.volume,
            color: tick.close >= tick.open ? "rgba(34, 197, 94, 0.35)" : "rgba(251, 103, 103, 0.35)",
          });

          // Refresh overlays when a candle closes or every tick for smooth live tracking
          if (k.x || indicatorsRef.current.ema9 || indicatorsRef.current.ma20 || indicatorsRef.current.bb || indicatorsRef.current.vwap) {
            syncOverlays(arr, s, indicatorsRef.current, interval);
          }

          if (prevClose !== undefined && tick.close !== prevClose) {
            triggerFlash(tick.close > prevClose ? "up" : "down");
          }

          setHud((prev) => (prev?.isHover ? prev : { ...tick, isHover: false }));
          onLivePriceRef.current?.(tick.close);
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onerror = () => {
        clearTimeout(openTimeout);
      };

      ws.onclose = () => {
        clearTimeout(openTimeout);
        if (!active) return;
        if (!opened) {
          connectWebSocket(hostIndex + 1);
        } else {
          // Reconnect after short delay or fall back to polling
          startPollingFallback();
        }
      };
    };

    const loadInitial = async () => {
      setLoading(true);
      setErrorMsg(null);
      setStreamState("connecting");
      try {
        const res = await fetch(
          `/api/crypto/${encodeURIComponent(cleanSymbol)}/chart?interval=${interval}&limit=500`,
          { cache: "no-store", signal: ctrl.signal }
        );
        if (!res.ok) {
          const j = await res.json().catch(() => null);
          throw new Error(j?.error || "Gagal memuat candlestick Binance");
        }
        const json: CryptoChartResponse = await res.json();
        if (!active) return;
        candlesDataRef.current = json.candles;
        setDataSource(json.source);
        renderFullSeries(json.candles, multRef.current, currency, indicatorsRef.current, interval, true);
        const last = json.candles[json.candles.length - 1];
        if (last) {
          setHud({ ...last, isHover: false });
          onLivePriceRef.current?.(last.close);
        }
        if (json.source === "binance") {
          connectWebSocket(0);
        } else {
          startPollingFallback();
        }
      } catch (err) {
        if (!active || ctrl.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : "Gagal memuat grafik Binance");
        setStreamState("error");
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadInitial();

    return () => {
      active = false;
      ctrl.abort();
      if (ws) {
        try {
          ws.close();
        } catch {}
      }
      if (pollTimer) clearInterval(pollTimer);
      if (flashTimer) clearTimeout(flashTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanSymbol, pair, interval]);

  const activeCandle = hud;
  const isUp = activeCandle ? activeCandle.close >= activeCandle.open : true;
  const barPct =
    activeCandle && activeCandle.open > 0
      ? ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100
      : 0;

  return (
    <div className="relative w-full select-none">
      {/* ── Top Control Bar: Live OHLCV HUD, Indicators, Currency & Timeframes ── */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-200/70 bg-zinc-50/70 px-4 py-2.5 dark:border-white/10 dark:bg-white/[0.02]">
        {/* Left: Live Binance Stream Pill & OHLCV */}
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
          {/* Stream Status Badge */}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-black tracking-wide border ${
              streamState === "ws_live"
                ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-400"
                : streamState === "polling"
                ? "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-400"
                : streamState === "error"
                ? "bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-400"
                : "bg-zinc-200/70 text-zinc-600 border-zinc-300 dark:bg-white/10 dark:text-zinc-300 dark:border-white/15"
            }`}
          >
            <span className="relative flex h-1.5 w-1.5">
              {streamState === "ws_live" && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              )}
              <span
                className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                  streamState === "ws_live"
                    ? "bg-emerald-500"
                    : streamState === "polling"
                    ? "bg-amber-500"
                    : streamState === "error"
                    ? "bg-rose-500"
                    : "bg-zinc-400"
                }`}
              />
            </span>
            <span>
              {streamState === "ws_live"
                ? `LIVE BINANCE WS · ${pair}`
                : streamState === "polling"
                ? `${dataSource === "binance" ? "BINANCE" : "LIVE"} POLLING · ${pair}`
                : streamState === "error"
                ? "OFFLINE"
                : "MENGHUBUNGKAN..."}
            </span>
          </span>

          {activeCandle && (
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span className="rounded-full bg-zinc-200/60 px-2 py-0.5 text-[10px] font-bold text-zinc-800 dark:bg-white/10 dark:text-zinc-200">
                {formatWibTime(activeCandle.time, interval === "1d" || interval === "1w")}
              </span>
              <span>
                O: <strong className="text-zinc-900 dark:text-zinc-100">{formatCryptoPrice(activeCandle.open * mult, currency)}</strong>
              </span>
              <span>
                H: <strong className="text-emerald-600 dark:text-emerald-400">{formatCryptoPrice(activeCandle.high * mult, currency)}</strong>
              </span>
              <span>
                L: <strong className="text-rose-500">{formatCryptoPrice(activeCandle.low * mult, currency)}</strong>
              </span>
              <span
                className={`rounded px-1.5 py-0.5 transition-colors duration-300 ${
                  tickFlash === "up"
                    ? "bg-emerald-500/20"
                    : tickFlash === "down"
                    ? "bg-rose-500/20"
                    : ""
                }`}
              >
                C:{" "}
                <strong className={isUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>
                  {formatCryptoPrice(activeCandle.close * mult, currency)}
                </strong>{" "}
                <span className={`text-[10px] font-bold ${isUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}`}>
                  ({barPct >= 0 ? "+" : ""}{barPct.toFixed(2)}%)
                </span>
              </span>
            </div>
          )}
        </div>

        {/* Right: Currency, Indicator Toggles, Timeframe Pills, Fit Button */}
        <div className="flex flex-wrap items-center gap-2">
          {/* USDT / IDR Currency Switcher */}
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

          {/* Technical Indicator Pills */}
          <div className="flex items-center gap-0.5 rounded-full ios-glass-subtle p-0.5 text-[10.5px]">
            {(
              [
                { key: "ema9", label: "EMA9", active: "bg-cyan-600 text-white" },
                { key: "ma20", label: "MA20", active: "bg-violet-600 text-white" },
                { key: "bb", label: "BB", active: "bg-sky-600 text-white" },
                { key: "vwap", label: "VWAP", active: "bg-amber-500 text-white" },
              ] as const
            ).map((ind) => (
              <button
                key={ind.key}
                type="button"
                aria-pressed={indicators[ind.key]}
                onClick={() => setIndicators((p) => ({ ...p, [ind.key]: !p[ind.key] }))}
                className={`rounded-full px-2 py-0.5 font-bold transition ${
                  indicators[ind.key]
                    ? `${ind.active} shadow-xs`
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                {ind.label}
              </button>
            ))}
          </div>

          {/* Timeframe Switcher */}
          <div className="flex items-center gap-0.5 rounded-full ios-glass-subtle p-0.5 text-[11px]">
            {INTERVALS.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => setIntervalState(tf.id)}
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

          {/* Fit View */}
          <button
            type="button"
            onClick={() => chartRef.current?.timeScale().fitContent()}
            className="rounded-full border border-zinc-200/80 bg-white px-2.5 py-0.5 text-[10.5px] font-bold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-200 transition"
            title="Sesuaikan seluruh candlestick ke layar"
          >
            ↺ Fit
          </button>
        </div>
      </div>

      {/* ── TradingView Lightweight Charts Canvas Container ── */}
      <div className="relative w-full overflow-hidden" style={{ height: `${height}px` }}>
        <div ref={chartContainerRef} className="h-full w-full" />

        {loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/70 backdrop-blur-xs dark:bg-[#12141a]/70">
            <div className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 py-2 text-xs font-bold text-zinc-700 shadow-md dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-200">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
              <span>Memuat candlestick live Binance {pair}...</span>
            </div>
          </div>
        )}

        {errorMsg && !loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/90 p-6 text-center dark:bg-[#12141a]/90">
            <div className="max-w-sm space-y-2">
              <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{errorMsg}</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Coba ganti ke tab <strong>TradingView Embed</strong> di atas atau pilih timeframe lain.
              </p>
            </div>
          </div>
        )}

        {/* Bottom Subtle Guide */}
        <div className="pointer-events-none absolute bottom-1.5 left-3 z-10 hidden sm:flex items-center gap-2 rounded-full border border-zinc-200/60 bg-white/85 px-2.5 py-0.5 text-[10px] font-medium text-zinc-500 backdrop-blur-xs dark:border-white/10 dark:bg-black/60 dark:text-zinc-400">
          <span>⚡ Engine TradingView Lightweight Charts · Data Real-Time Binance Spot</span>
        </div>
      </div>
    </div>
  );
}
