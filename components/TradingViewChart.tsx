"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { cleanAssetSymbol, resolveTradingViewSymbol, type TvAssetType } from "@/lib/tvSymbol";
import { ProTradingChart, type ChartTradePlanOverlay } from "./ProTradingChart";
import type { BinanceInterval } from "@/lib/binanceChart";

export type ChartTimeframe = "1" | "5" | "15" | "60" | "D" | "W";
export type ChartHeightPreset = 520 | 640 | 780;

interface LiveQuoteData {
  price: number | null;
  change: number | null;
  changePct: number | null;
  bid: number | null;
  ask: number | null;
  volume: number | null;
  high: number | null;
  low: number | null;
}

interface TradingViewChartProps {
  symbol: string;
  type?: TvAssetType;
  theme?: "dark" | "light";
  height?: number;
  defaultInterval?: ChartTimeframe;
  showTimeframeBar?: boolean;
  tradePlan?: ChartTradePlanOverlay | null;
}

function mapDefaultInterval(tf: ChartTimeframe): BinanceInterval {
  switch (tf) {
    case "1": return "1m";
    case "5": return "5m";
    case "15": return "15m";
    case "60": return "1h";
    case "W": return "1w";
    case "D":
    default:
      return "1d";
  }
}

function getIdxMarketStatus(): {
  label: string;
  isOpen: boolean;
  color: string;
  subtext: string;
  nextOpen: string;
} {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const wib = new Date(utc + 7 * 3600000);
  const day = wib.getDay();
  const hour = wib.getHours();
  const min = wib.getMinutes();
  const totalMin = hour * 60 + min;

  if (day === 0 || day === 6) {
    return {
      label: "Pasar Libur (Akhir Pekan)",
      isOpen: false,
      color: "text-zinc-400",
      subtext: "Bursa Efek Indonesia libur akhir pekan",
      nextOpen: "Senin 09:00 WIB",
    };
  }

  const isFriday = day === 5;
  const session1End = isFriday ? 11 * 60 + 30 : 12 * 60;
  const session2Start = isFriday ? 14 * 60 : 13 * 60 + 30;

  if (totalMin >= 8 * 60 + 45 && totalMin < 8 * 60 + 59) {
    return {
      label: "Pra-Pembukaan (08:45-08:59 WIB)",
      isOpen: true,
      color: "text-amber-500",
      subtext: "Sesi pra-pembukaan bursa berlangsung",
      nextOpen: "Sesi I 09:00 WIB",
    };
  }
  if (totalMin >= 9 * 60 && totalMin < session1End) {
    return {
      label: "Sesi I Aktif",
      isOpen: true,
      color: "text-emerald-500",
      subtext: "Pasar sedang berlangsung secara live",
      nextOpen: `Istirahat ${isFriday ? "11:30" : "12:00"} WIB`,
    };
  }
  if (totalMin >= session1End && totalMin < session2Start) {
    return {
      label: "Istirahat Siang",
      isOpen: false,
      color: "text-amber-500",
      subtext: "Perdagangan sesi I selesai, rehat siang",
      nextOpen: `Sesi II ${isFriday ? "14:00" : "13:30"} WIB`,
    };
  }
  if (totalMin >= session2Start && totalMin < 15 * 60 + 49) {
    return {
      label: "Sesi II Aktif",
      isOpen: true,
      color: "text-emerald-500",
      subtext: "Pasar sedang berlangsung secara live",
      nextOpen: "Pra-Penutupan 15:50 WIB",
    };
  }
  if (totalMin >= 15 * 60 + 50 && totalMin <= 16 * 60) {
    return {
      label: "Pra-Penutupan (15:50-16:00 WIB)",
      isOpen: true,
      color: "text-amber-500",
      subtext: "Pembentukan harga penutupan resmi",
      nextOpen: "Pasar Tutup 16:15 WIB",
    };
  }
  if (totalMin > 16 * 60 && totalMin <= 16 * 60 + 15) {
    return {
      label: "Pasca-Penutupan (16:05-16:15 WIB)",
      isOpen: false,
      color: "text-amber-500",
      subtext: "Transaksi crossing akhir hari",
      nextOpen: isFriday ? "Senin 09:00 WIB" : "Besok 09:00 WIB",
    };
  }

  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const nextDayName = isFriday ? "Senin" : days[(day + 1) % 7];
  const nextOpenStr = totalMin < 8 * 60 + 45 ? "Hari ini 09:00 WIB" : `${nextDayName} 09:00 WIB`;

  return {
    label: "Pasar Tutup",
    isOpen: false,
    color: "text-zinc-400",
    subtext: "Perdagangan BEI hari ini telah berakhir",
    nextOpen: nextOpenStr,
  };
}

const DEFAULT_IDX_STATUS = {
  label: "Memeriksa Sesi BEI...",
  isOpen: true,
  color: "text-zinc-500",
  subtext: "Memeriksa status perdagangan Bursa Efek Indonesia",
  nextOpen: "09:00 WIB",
};

const CRYPTO_MARKET_STATUS = {
  label: "Pasar 24/7 Live",
  isOpen: true,
  color: "text-emerald-500",
  subtext: "Pasar kripto beroperasi tanpa henti 24 jam sehari, 7 hari seminggu",
  nextOpen: "24/7",
};

export function TradingViewChart({
  symbol,
  type = "stock",
  theme,
  height = 640,
  defaultInterval = "15",
  showTimeframeBar = true,
  tradePlan = null,
}: TradingViewChartProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [chartEngine, setChartEngine] = useState<"pro" | "embed">("pro");
  const [timeframe, setTimeframe] = useState<ChartTimeframe>(defaultInterval);
  const [customHeight, setCustomHeight] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewportH, setViewportH] = useState<number>(800);
  const [idxMarketStatus, setIdxMarketStatus] = useState(DEFAULT_IDX_STATUS);

  const currentHeight = isFullscreen
    ? Math.max(460, viewportH - 150)
    : customHeight ?? (height >= 360 ? height : 640);

  useEffect(() => {
    if (type === "crypto") return;
    const sync = () => setIdxMarketStatus(getIdxMarketStatus());
    const init = setTimeout(sync, 0);
    const timer = setInterval(sync, 60_000);
    return () => {
      clearTimeout(init);
      clearInterval(timer);
    };
  }, [type]);

  const idxStatus = type === "crypto" ? CRYPTO_MARKET_STATUS : idxMarketStatus;

  const [liveQuote, setLiveQuote] = useState<LiveQuoteData>({
    price: null,
    change: null,
    changePct: null,
    bid: null,
    ask: null,
    volume: null,
    high: null,
    low: null,
  });
  const [tickDirection, setTickDirection] = useState<"up" | "down" | null>(null);
  const [lastUpdatedSec, setLastUpdatedSec] = useState<number>(0);
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [refreshInterval, setRefreshInterval] = useState<number>(15);

  const cleanSymbol = cleanAssetSymbol(symbol);
  const tvSymbol = resolveTradingViewSymbol(symbol, type);

  useEffect(() => {
    const syncFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setViewportH(window.innerHeight || 800);
    };
    const onResize = () => setViewportH(window.innerHeight || 800);
    document.addEventListener("fullscreenchange", syncFs);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("fullscreenchange", syncFs);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const toggleFullscreen = async () => {
    if (!wrapperRef.current) return;
    try {
      if (!document.fullscreenElement) {
        setViewportH(window.innerHeight || 800);
        await wrapperRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.error("Fullscreen toggle failed:", err);
    }
  };

  // Detect dark or light theme from html class
  const [detectedTheme, setDetectedTheme] = useState<"dark" | "light">("light");
  const activeTheme = theme ?? detectedTheme;

  useEffect(() => {
    if (theme || typeof document === "undefined") return;
    const syncTheme = () => {
      setDetectedTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    };
    const init = setTimeout(syncTheme, 0);
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      clearTimeout(init);
      observer.disconnect();
    };
  }, [theme]);

  // Live quote header polling
  const fetchLiveQuote = useCallback(
    async (signal?: AbortSignal) => {
      if (!cleanSymbol) return;
      try {
        const endpoint =
          type === "crypto"
            ? `/api/crypto/${cleanSymbol}?refresh=1`
            : type === "index"
              ? `/api/ihsg`
              : `/api/saham/${cleanSymbol}?refresh=1`;

        const res = await fetch(endpoint, { cache: "no-store", signal });
        if (!res.ok || signal?.aborted) return;
        const data = await res.json();
        if (signal?.aborted) return;

        if ((type === "stock" || type === "index") && typeof data.harga === "number") {
          setLiveQuote((prev) => {
            if (prev.price !== null && data.harga !== prev.price) {
              setTickDirection(data.harga > prev.price ? "up" : "down");
              setTimeout(() => setTickDirection(null), 1400);
            }
            return {
              price: data.harga,
              change: data.perubahan ?? null,
              changePct: data.perubahan_pct ?? null,
              bid: data.order_book?.bid ?? null,
              ask: data.order_book?.ask ?? null,
              volume: data.volume ?? null,
              high: data.hari_tinggi ?? null,
              low: data.hari_rendah ?? null,
            };
          });
          setLastUpdatedSec(0);
        } else if (type === "crypto" && (typeof data.price_usd === "number" || typeof data.p_usd === "number")) {
          const nextPrice = typeof data.price_usd === "number" ? data.price_usd : data.p_usd;
          setLiveQuote((prev) => {
            if (prev.price !== null && nextPrice !== prev.price) {
              setTickDirection(nextPrice > prev.price ? "up" : "down");
              setTimeout(() => setTickDirection(null), 1400);
            }
            return {
              price: nextPrice,
              change: null,
              changePct: data.change_24h ?? data.chg_24h ?? null,
              bid: null,
              ask: null,
              volume: data.volume_24h ?? data.volume_24h_usd ?? null,
              high: data.high_24h ?? null,
              low: data.low_24h ?? null,
            };
          });
          setLastUpdatedSec(0);
        }
      } catch {
        // Ignore network hiccup
      } finally {
        if (!signal?.aborted) setIsFetching(false);
      }
    },
    [cleanSymbol, type]
  );

  useEffect(() => {
    const ctrl = new AbortController();
    const init = setTimeout(() => void fetchLiveQuote(ctrl.signal), 0);
    return () => {
      clearTimeout(init);
      ctrl.abort();
    };
  }, [fetchLiveQuote]);

  useEffect(() => {
    if (refreshInterval <= 0) return;
    const intervalSec = !idxStatus.isOpen && type !== "crypto" ? Math.max(refreshInterval, 60) : refreshInterval;
    const timer = setInterval(() => {
      if (!document.hidden) {
        void fetchLiveQuote();
      }
    }, intervalSec * 1000);
    return () => clearInterval(timer);
  }, [fetchLiveQuote, refreshInterval, idxStatus.isOpen, type]);

  useEffect(() => {
    const secTimer = setInterval(() => {
      setLastUpdatedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(secTimer);
  }, []);

  const effectiveEmbedHeight = isFullscreen ? `${currentHeight}px` : `${currentHeight}px`;

  // Mount Optional TradingView Embed Widget only when "embed" tab is selected
  useEffect(() => {
    if (chartEngine !== "embed") return;
    const container = containerRef.current;
    if (!container) return;

    container.innerHTML = "";

    const widgetContainer = document.createElement("div");
    widgetContainer.className = "tradingview-widget-container__widget";
    widgetContainer.style.cssText = `width: 100%; height: ${effectiveEmbedHeight}; min-height: ${effectiveEmbedHeight}; display: block; position: relative;`;
    container.appendChild(widgetContainer);

    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.type = "text/javascript";
    script.async = true;

    script.innerHTML = JSON.stringify({
      width: "100%",
      height: currentHeight,
      autosize: false,
      symbol: tvSymbol,
      interval: type !== "crypto" && !["D", "W"].includes(timeframe) ? "D" : timeframe,
      timezone: "Asia/Jakarta",
      theme: activeTheme === "dark" ? "dark" : "light",
      style: "1",
      locale: "id",
      enable_publishing: false,
      allow_symbol_change: true,
      hide_side_toolbar: false,
      hide_top_toolbar: false,
      withdateranges: true,
      save_image: true,
      details: false,
      hotlist: false,
      calendar: false,
      support_host: "https://www.tradingview.com",
    });

    container.appendChild(script);

    return () => {
      container.innerHTML = "";
    };
  }, [chartEngine, tvSymbol, timeframe, activeTheme, currentHeight, effectiveEmbedHeight, type]);

  const handleProLivePrice = useCallback((nextPrice: number) => {
    setLiveQuote((prev) => {
      if (prev.price !== null && nextPrice !== prev.price) {
        setTickDirection(nextPrice > prev.price ? "up" : "down");
        setTimeout(() => setTickDirection(null), 900);
      }
      return { ...prev, price: nextPrice };
    });
    setLastUpdatedSec(0);
  }, []);

  return (
    <div
      ref={wrapperRef}
      className={`relative w-full overflow-hidden transition-all duration-200 flex flex-col ${isFullscreen
        ? "fixed inset-0 z-50 flex h-screen w-screen flex-col bg-white dark:bg-[#12141a]"
        : "ios-glass-canvas rounded-[32px] border border-zinc-200/80 shadow-2xl dark:border-white/10"
        }`}
    >
      {/* ── BAR 1: Live Quote Ticker & Market Status ── */}
      {showTimeframeBar && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/60 px-5 py-2.5 bg-zinc-50/60 dark:bg-white/[0.02] dark:border-white/5">
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-4">
            {idxStatus.isOpen ? (
              <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 border border-emerald-500/20">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22C55E] opacity-75"></span>
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#22C55E]"></span>
                </span>
                <span className="text-[10px] font-black tracking-wide text-emerald-600 dark:text-emerald-400">
                  {type === "crypto" ? `REAL-TIME 24/7 · ${tvSymbol}` : `PRO CHART · ${tvSymbol}`}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 rounded-full bg-zinc-200/80 dark:bg-white/10 px-2.5 py-0.5 border border-zinc-300 dark:border-white/15">
                <span className="relative flex h-2 w-2">
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-zinc-400"></span>
                </span>
                <span className="text-[10px] font-black tracking-wide text-zinc-600 dark:text-zinc-300">
                  PASAR TUTUP (OFFLINE)
                </span>
              </div>
            )}

            <span className={`text-[11px] font-bold ${idxStatus.color} flex items-center gap-1`}>
              <span>{idxStatus.isOpen ? "⏱" : "🌙"}</span>
              <span>{idxStatus.label}</span>
              {!idxStatus.isOpen && type !== "crypto" && (
                <span className="hidden lg:inline font-medium text-zinc-400 dark:text-zinc-500 text-[10px]">
                  · Buka {idxStatus.nextOpen}
                </span>
              )}
            </span>

            {liveQuote.price !== null && (
              <div
                className={`flex items-center gap-2 rounded-lg px-2 py-0.5 transition-all duration-300 ${tickDirection === "up"
                  ? "flash-up bg-emerald-500/15"
                  : tickDirection === "down"
                    ? "flash-down bg-rose-500/15"
                    : "bg-transparent"
                  }`}
              >
                <span className="text-sm font-black text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {type === "crypto"
                    ? `$${liveQuote.price.toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: liveQuote.price < 1 ? 6 : 2,
                    })}`
                    : type === "index"
                      ? liveQuote.price.toLocaleString("id-ID", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })
                      : `Rp ${liveQuote.price.toLocaleString("id-ID")}`}
                </span>

                {!idxStatus.isOpen && type !== "crypto" && (
                  <span className="rounded bg-zinc-200/70 dark:bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-zinc-600 dark:text-zinc-400">
                    Close
                  </span>
                )}

                {liveQuote.changePct !== null && (
                  <span
                    className={`text-xs font-bold tabular-nums flex items-center ${liveQuote.changePct >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-[#FB6767]"
                      }`}
                  >
                    <span>{liveQuote.changePct >= 0 ? "▲" : "▼"}</span>
                    <span>
                      {liveQuote.change !== null && type === "stock"
                        ? ` ${liveQuote.change > 0 ? "+" : ""}${liveQuote.change} (`
                        : " "}
                      {liveQuote.changePct > 0 ? "+" : ""}
                      {liveQuote.changePct.toFixed(2)}%
                      {liveQuote.change !== null && type === "stock" ? ")" : ""}
                    </span>
                  </span>
                )}
              </div>
            )}

            {liveQuote.bid !== null && liveQuote.ask !== null && (
              <div className="hidden md:flex items-center gap-2 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                <span className="text-emerald-600 dark:text-emerald-400">Bid: {liveQuote.bid.toLocaleString("id-ID")}</span>
                <span className="text-zinc-300 dark:text-zinc-600">/</span>
                <span className="text-rose-500">Ask: {liveQuote.ask.toLocaleString("id-ID")}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <div className="hidden sm:flex items-center gap-1 text-[11px] font-bold text-zinc-400">
              <span>Auto:</span>
              {[5, 15, 30, 0].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setRefreshInterval(sec)}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${refreshInterval === sec
                    ? sec === 0
                      ? "bg-amber-500 text-white"
                      : "bg-zinc-800 text-white dark:bg-white dark:text-zinc-900"
                    : "hover:text-zinc-700 dark:hover:text-zinc-200"
                    }`}
                >
                  {sec === 0 ? "Jeda" : `${sec}s`}
                </button>
              ))}
            </div>

            <span className="text-[10px] text-zinc-400 font-medium">
              {lastUpdatedSec <= 1 ? "Baru saja" : `${lastUpdatedSec}s lalu`}
            </span>

            <button
              type="button"
              onClick={() => {
                setIsFetching(true);
                void fetchLiveQuote();
              }}
              disabled={isFetching}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-300 transition shadow-2xs disabled:opacity-50"
              title="Perbarui data quote sekarang"
            >
              <span className={`inline-block ${isFetching ? "animate-spin" : ""}`}>↻</span>
              <span className="hidden sm:inline">Segarkan</span>
            </button>
          </div>
        </div>
      )}

      {/* ── BAR 2: Engine Switcher (Pro Chart 1M-1W + Drawing Tools vs Embed), Height & Fullscreen ── */}
      {showTimeframeBar && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-200/70 px-5 py-2.5 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 rounded-full ios-glass-subtle p-0.5">
              <button
                type="button"
                onClick={() => setChartEngine("pro")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${chartEngine === "pro"
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-xs"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                  }`}
                title="Engine TradingView Lightweight Charts: Bebas Timeframe 1M–1W + Drawing Tools (Trendline, HLine, Fib, Measure) + Indikator Multi-Pane"
              >
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                </span>
                <span>
                  {type === "crypto"
                    ? "⚡ Pro Chart Real-Time + Drawing Tools"
                    : "⚡ Pro Chart (1M–1W + Drawing Tools)"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setChartEngine("embed")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${chartEngine === "embed"
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-xs"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                  }`}
                title="Widget Embed TradingView Eksternal (IDX dibatasi 1D/1W oleh TradingView)"
              >
                <span>📊 TradingView Embed{type !== "crypto" ? " (1D/1W)" : ""}</span>
              </button>
            </div>

            {chartEngine === "embed" && (
              <div className="flex items-center gap-1 rounded-full ios-glass-subtle p-0.5">
                <span className="text-[10px] font-bold text-zinc-400 pl-2 pr-0.5">TF:</span>
                {(type === "crypto"
                  ? ([
                    { id: "1", label: "1M" },
                    { id: "5", label: "5M" },
                    { id: "15", label: "15M" },
                    { id: "60", label: "1H" },
                    { id: "D", label: "1D" },
                    { id: "W", label: "1W" },
                  ] as const)
                  : ([
                    { id: "D", label: "1D" },
                    { id: "W", label: "1W" },
                  ] as const)
                ).map((tf) => (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => setTimeframe(tf.id)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold transition ${timeframe === tf.id
                      ? "bg-[#191919] text-white shadow-xs dark:bg-white dark:text-[#191919]"
                      : "text-zinc-600 hover:text-[#191919] dark:text-zinc-400 dark:hover:text-white"
                      }`}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {!isFullscreen && (
              <div className="hidden sm:flex items-center gap-1 rounded-full ios-glass-subtle p-0.5">
                <span className="text-[10px] font-bold text-zinc-400 dark:text-zinc-500 pl-2 pr-0.5">Tinggi:</span>
                {(
                  [
                    { h: 520, label: "520px" },
                    { h: 640, label: "640px" },
                    { h: 780, label: "780px" },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.h}
                    type="button"
                    onClick={() => setCustomHeight(preset.h)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${currentHeight === preset.h
                      ? "bg-[#191919] text-white shadow-xs dark:bg-white dark:text-[#191919]"
                      : "text-zinc-600 hover:text-[#191919] dark:text-zinc-400 dark:hover:text-white"
                      }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition shadow-2xs ${isFullscreen
                ? "border-[#FB6767] bg-[#FB6767]/10 text-[#FB6767] hover:bg-[#FB6767]/20"
                : "border-zinc-200/80 bg-white text-zinc-800 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                }`}
              title={isFullscreen ? "Keluar dari Layar Penuh (ESC)" : "Perbesar Grafik ke Layar Penuh Monitor"}
            >
              <span>{isFullscreen ? "✕ Keluar Layar Penuh (ESC)" : "⛶ Layar Penuh"}</span>
            </button>

            <a
              href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-3 py-1 text-xs font-bold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-300 transition shadow-2xs"
              title="Buka chart di tradingview.com"
            >
              <span>TradingView</span>
              <span>↗</span>
            </a>
          </div>
        </div>
      )}

      {/* ── MARKET CLOSED NOTICE BANNER (IDX Stocks & IHSG) ── */}
      {!idxStatus.isOpen && type !== "crypto" && !isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2 bg-zinc-100/90 dark:bg-white/[0.03] border-b border-zinc-200/70 dark:border-white/10 text-xs">
          <div className="flex items-center gap-2">
            <span className="flex h-2 w-2 rounded-full bg-zinc-400 shrink-0" />
            <span className="font-extrabold text-zinc-900 dark:text-zinc-100">🌙 {idxStatus.label}:</span>
            <span className="text-zinc-600 dark:text-zinc-400">
              Menampilkan harga penutupan resmi (Closing Price). Buka kembali <strong>{idxStatus.nextOpen}</strong>.
            </span>
          </div>
          <span className="rounded-full bg-amber-500/10 border border-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
            Intraday 1M–1W Aktif · Delay 15m
          </span>
        </div>
      )}

      {/* ── ENGINE 1 (DEFAULT): Pro Chart (TradingView Lightweight Charts + Drawing Tools + Multi-Pane + Full TF) ── */}
      {chartEngine === "pro" && (
        <ProTradingChart
          symbol={symbol}
          type={type}
          height={currentHeight}
          theme={activeTheme}
          defaultInterval={mapDefaultInterval(defaultInterval)}
          isMarketOpen={idxStatus.isOpen}
          onLivePrice={handleProLivePrice}
          tradePlan={tradePlan}
        />
      )}

      {/* ── ENGINE 2 (OPTIONAL): External TradingView Embed Widget ── */}
      {chartEngine === "embed" && (
        <div
          ref={containerRef}
          className="tradingview-widget-container relative w-full overflow-hidden"
          style={{
            width: "100%",
            height: effectiveEmbedHeight,
            minHeight: effectiveEmbedHeight,
          }}
        />
      )}
    </div>
  );
}
