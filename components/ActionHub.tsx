"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  calculatePositionPlan,
  calculateRiskBasedPositionPlan,
  type ActionHubInvestItem,
  type ActionHubMode,
  type ActionHubResponse,
  type ActionHubSwingItem,
  type ConfluenceSummary,
  type PositionSizingMode,
} from "@/lib/actionHub";
import { compact, num, pct, rp } from "@/lib/format";
import { StockLogo } from "./StockLogo";
import { Card } from "./ui";
import { StarButton } from "./Watchlist";

const BUDGET_PRESETS = [
  { label: "Rp 2 Jt", value: 2_000_000 },
  { label: "Rp 5 Jt", value: 5_000_000 },
  { label: "Rp 10 Jt", value: 10_000_000 },
  { label: "Rp 25 Jt", value: 25_000_000 },
] as const;

const RISK_PRESETS = [
  { label: "Rp 100 Rb", value: 100_000 },
  { label: "Rp 250 Rb", value: 250_000 },
  { label: "Rp 500 Rb", value: 500_000 },
  { label: "Rp 1 Jt", value: 1_000_000 },
] as const;

const MODE_TABS: {
  id: ActionHubMode;
  icon: string;
  label: string;
  shortDesc: string;
  horizon: string;
}[] = [
  {
    id: "swing",
    icon: "⚡",
    label: "Trading Cepat (Swing)",
    shortDesc: "Kandidat momentum dengan Area Entry, TP1/TP2, dan Stop Loss siap pakai.",
    horizon: "1–5 hari bursa",
  },
  {
    id: "fundamental",
    icon: "🏛️",
    label: "Investasi Fundamental",
    shortDesc: "Kualitas laba, valuasi, pertumbuhan, dan dividen terbaik di sektornya.",
    horizon: "3–12+ bulan",
  },
  {
    id: "dividen",
    icon: "💰",
    label: "Pemburu Dividen",
    shortDesc: "Yield dividen menarik dengan dukungan profitabilitas & likuiditas terjaga.",
    horizon: "Passive income",
  },
  {
    id: "valuasi",
    icon: "💎",
    label: "Saham Murah (Valuasi)",
    shortDesc: "PER & PBV relatif terdiskon dibanding rata-rata emiten sejenis di sektornya.",
    horizon: "Value investing",
  },
];

const wibDateTime = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const wibDate = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

function formatUpdated(ts: number | null | undefined): string {
  if (!ts) return "—";
  try {
    return `${wibDateTime.format(new Date(ts))} WIB`;
  } catch {
    return "—";
  }
}

function formatExDate(ts: number | null): string | null {
  if (!ts) return null;
  try {
    return wibDate.format(new Date(ts));
  } catch {
    return null;
  }
}

function openAiForStock(kode: string, contextText: string) {
  window.dispatchEvent(
    new CustomEvent("open-ai-chat", {
      detail: {
        asset: kode,
        type: "stock",
        initialPrompt: `Analisa saham ${kode} untuk saya secara singkat dan praktis: ${contextText}. Jelaskan alasan masuk akal, risiko utama, area support/entry, dan batas Stop Loss.`,
      },
    })
  );
}

function openAiGeneral(macroLabel: string, topCodes: string[]) {
  const list = topCodes.length ? topCodes.join(", ") : "saham unggulan IDX";
  window.dispatchEvent(
    new CustomEvent("open-ai-chat", {
      detail: {
        type: "stock",
        initialPrompt: `Kondisi pasar hari ini: ${macroLabel}. Dari kandidat teratas saat ini (${list}), mana 2 saham yang paling menarik beserta risiko dan rencana entry/SL-nya?`,
      },
    })
  );
}

export function ActionHub() {
  const [data, setData] = useState<ActionHubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ActionHubMode>("swing");
  const [userPickedMode, setUserPickedMode] = useState(false);
  const [sizingMode, setSizingMode] = useState<PositionSizingMode>("budget");
  const [budget, setBudget] = useState<number>(5_000_000);
  const [maxRisk, setMaxRisk] = useState<number>(250_000);
  const [watchlistCount, setWatchlistCount] = useState<number>(0);
  const [openSimCount, setOpenSimCount] = useState<number>(0);

  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const isManualRefresh = refreshTick > 0;
    const url = isManualRefresh ? "/api/kompas?refresh=1" : "/api/kompas";

    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json()) as ActionHubResponse & { error?: string };
        if (!res.ok) {
          throw new Error(json.error ?? "Gagal memuat data Kompas Saham.");
        }
        if (!controller.signal.aborted) {
          setData(json);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Gagal memuat data.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [refreshTick]);

  const triggerRefresh = useCallback(() => {
    setRefreshing(true);
    setError(null);
    setRefreshTick((t) => t + 1);
  }, []);

  // Read local Watchlist & Paper Trading counters asynchronously
  useEffect(() => {
    const syncLocalCounts = () => {
      try {
        const wlRaw = localStorage.getItem("ihsg-watchlist");
        if (wlRaw) {
          const parsed = JSON.parse(wlRaw);
          if (Array.isArray(parsed)) setWatchlistCount(parsed.length);
        }
        const ptRaw = localStorage.getItem("investara-virtual-trades");
        if (ptRaw) {
          const parsed = JSON.parse(ptRaw);
          if (Array.isArray(parsed)) {
            setOpenSimCount(parsed.filter((t: { status?: string }) => t?.status === "OPEN").length);
          }
        }
      } catch {
        // ignore storage errors
      }
    };
    const timer = window.setTimeout(syncLocalCounts, 0);
    window.addEventListener("storage", syncLocalCounts);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", syncLocalCounts);
    };
  }, []);

  // Derive active tab: respect user click, otherwise default cleanly (swing if available, else advice preferred)
  const activeMode: ActionHubMode = useMemo(() => {
    if (userPickedMode) return mode;
    if (!data) return mode;
    if (data.swing.length > 0 && data.advice.preferredMode === "swing") return "swing";
    if (data.advice.preferredMode === "dividen" && data.dividen.length > 0) return "dividen";
    if (data.swing.length > 0) return "swing";
    return "fundamental";
  }, [data, mode, userPickedMode]);

  const activeTabMeta = MODE_TABS.find((t) => t.id === activeMode) ?? MODE_TABS[0];

  const activeInvestItems: ActionHubInvestItem[] = useMemo(() => {
    if (!data) return [];
    if (activeMode === "fundamental") return data.fundamental;
    if (activeMode === "dividen") return data.dividen;
    if (activeMode === "valuasi") return data.valuasi;
    return [];
  }, [activeMode, data]);

  const compareHref = useMemo(() => {
    if (!data) return "/bandingkan";
    const codes =
      activeMode === "swing"
        ? data.swing.slice(0, 4).map((x) => x.kode)
        : activeInvestItems.slice(0, 4).map((x) => x.kode);
    return codes.length >= 2 ? `/bandingkan?k=${codes.join(",")}` : "/bandingkan";
  }, [activeInvestItems, activeMode, data]);

  const regimeBadge = useMemo(() => {
    const r = data?.macro.regime ?? "NETRAL";
    if (r === "RISK_ON") {
      return {
        label: "KONDUSIF (RISK-ON)",
        cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
        dot: "bg-emerald-500",
      };
    }
    if (r === "RISK_OFF") {
      return {
        label: "WASPADA (RISK-OFF)",
        cls: "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300",
        dot: "bg-rose-500",
      };
    }
    return {
      label: "SELEKTIF (NETRAL)",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300",
      dot: "bg-amber-500",
    };
  }, [data?.macro.regime]);

  const topCodesForAi = useMemo(() => {
    if (!data) return [];
    if (activeMode === "swing") return data.swing.slice(0, 4).map((s) => s.kode);
    return activeInvestItems.slice(0, 4).map((s) => s.kode);
  }, [activeInvestItems, activeMode, data]);

  return (
    <main className="screen-shell screen-section space-y-5">
      {/* HERO HEADER */}
      <header className="crystal-intro flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full ios-glass-pill px-3 py-1 text-[11px] font-bold text-[#9A83FF] mb-2">
            <span>🧭</span>
            <span>KOMPAS SAHAM INVESTARA</span>
          </div>
          <h1 className="crystal-title">Kompas Saham — Peluang &amp; Rencana Entry</h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Satu halaman panduan lengkap dari hulu ke hilir: <strong>cek kondisi pasar → pilih gaya Anda → lihat Area Entry, Target Profit, &amp; Stop Loss → cek chart atau uji di simulasi</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openAiGeneral(data?.macro.label ?? "Pasar IDX hari ini", topCodesForAi)}
            className="crystal-primary control-button rounded-xl text-xs font-bold"
          >
            🤖 Minta AI Pilihkan
          </button>
          <button
            type="button"
            onClick={triggerRefresh}
            disabled={refreshing || loading}
            className="ios-glass-pill control-button rounded-xl text-xs font-semibold disabled:opacity-50"
          >
            {refreshing ? "Memperbarui..." : "↻ Perbarui Data"}
          </button>
        </div>
      </header>

      {/* ERROR STATE */}
      {error && (
        <Card className="border border-rose-500/30 bg-rose-500/5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-rose-600 dark:text-rose-400">Gagal memuat ringkasan pasar</p>
              <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{error}</p>
            </div>
            <button
              type="button"
              onClick={triggerRefresh}
              className="crystal-primary control-button rounded-xl text-xs font-bold"
            >
              Coba Lagi
            </button>
          </div>
        </Card>
      )}

      {/* LOADING SKELETON */}
      {loading && !data && (
        <div className="space-y-4">
          <Card className="animate-pulse space-y-3">
            <div className="h-5 w-48 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-14 w-full rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70" />
          </Card>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="animate-pulse space-y-3">
                <div className="h-6 w-32 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-24 w-full rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70" />
              </Card>
            ))}
          </div>
        </div>
      )}

      {data && (
        <>
          {/* SECTION 1: KOMPAS PASAR HARI INI */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#9A83FF]/15 text-xs font-black text-[#9A83FF]">
                  1
                </span>
                <h2 className="text-base font-extrabold tracking-tight">Kompas Pasar Hari Ini</h2>
              </div>
              <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Data: {data.universeCount} emiten IDX · Update {formatUpdated(data.updatedAt)}
              </span>
            </div>

            <div className="grid gap-3 lg:grid-cols-12">
              {/* IHSG + Rezim Makro */}
              <div className="ios-glass-subtle rounded-2xl p-4 lg:col-span-5 flex flex-col justify-between gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      Indeks IHSG
                    </p>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-2xl font-black tabular-nums">
                        {data.ihsg.harga != null ? num(data.ihsg.harga, 2) : "—"}
                      </span>
                      {data.ihsg.perubahan_pct != null && (
                        <span
                          className={`text-xs font-extrabold tabular-nums ${
                            data.ihsg.perubahan_pct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {pct(data.ihsg.perubahan_pct)}
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${regimeBadge.cls}`}
                  >
                    <span className={`size-2 rounded-full ${regimeBadge.dot}`} />
                    {regimeBadge.label}
                  </span>
                </div>

                <div>
                  <p className="text-xs font-bold text-foreground">{data.advice.headline}</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {data.advice.actionTip}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-lg bg-zinc-200/70 px-2 py-0.5 font-semibold dark:bg-white/10">
                    Saran risiko maks: {data.advice.maxRiskPerTradePct}% / transaksi
                  </span>
                  <Link href="/pasar" className="font-bold text-[#9A83FF] hover:underline">
                    Detail Pasar &amp; Makro →
                  </Link>
                </div>
              </div>

              {/* Top Sektor & Pintasan Personal */}
              <div className="ios-glass-subtle rounded-2xl p-4 lg:col-span-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Sektor Terkuat Hari Ini
                  </p>
                  <Link href="/pasar/heatmap" className="text-[11px] font-bold text-[#9A83FF] hover:underline">
                    Heatmap →
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.topSectors.length > 0 ? (
                    data.topSectors.map((sec) => (
                      <div key={sec.nama} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold">{sec.nama}</span>
                        <span
                          className={`shrink-0 rounded-lg px-2 py-0.5 font-bold tabular-nums ${
                            sec.perubahan_pct >= 0
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {pct(sec.perubahan_pct)}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-zinc-500">Data sektor belum tersedia.</p>
                  )}
                </div>
                {data.weakSectors.length > 0 && (
                  <div className="border-t border-zinc-200/60 pt-2 dark:border-white/10">
                    <p className="text-[10px] font-bold uppercase text-zinc-400 mb-1">Sektor Tertekan</p>
                    <div className="flex flex-wrap gap-1.5">
                      {data.weakSectors.map((sec) => (
                        <span
                          key={sec.nama}
                          className="rounded-lg bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400"
                        >
                          {sec.nama} ({pct(sec.perubahan_pct)})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Status Personal User */}
              <div className="ios-glass-subtle rounded-2xl p-4 lg:col-span-3 flex flex-col justify-between gap-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Ruang Kerja Anda
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/watchlist"
                    className="rounded-xl border border-zinc-200/70 bg-white/70 p-2.5 transition hover:border-[#9A83FF]/50 dark:border-white/10 dark:bg-white/[0.04]"
                  >
                    <p className="text-[10px] font-bold text-zinc-500">⭐ Watchlist</p>
                    <p className="mt-0.5 text-lg font-black tabular-nums">{watchlistCount}</p>
                  </Link>
                  <Link
                    href="/simulasi"
                    className="rounded-xl border border-zinc-200/70 bg-white/70 p-2.5 transition hover:border-[#9A83FF]/50 dark:border-white/10 dark:bg-white/[0.04]"
                  >
                    <p className="text-[10px] font-bold text-zinc-500">🧪 Simulasi</p>
                    <p className="mt-0.5 text-lg font-black tabular-nums">{openSimCount}</p>
                  </Link>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Link
                    href="/portofolio"
                    className="ios-glass-pill flex-1 rounded-xl px-2.5 py-1.5 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
                  >
                    💼 Portofolio
                  </Link>
                  <Link
                    href="/alerts"
                    className="ios-glass-pill flex-1 rounded-xl px-2.5 py-1.5 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
                  >
                    🔔 Alert
                  </Link>
                </div>
              </div>
            </div>
          </Card>

          {/* SECTION 2: PILIH GAYA & KANDIDAT TERBAIK */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#9A83FF]/15 text-xs font-black text-[#9A83FF]">
                  2
                </span>
                <div>
                  <h2 className="text-base font-extrabold tracking-tight">Pilih Gaya Anda — Kandidat Teratas Hari Ini</h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {activeTabMeta.shortDesc} <span className="font-semibold text-foreground">({activeTabMeta.horizon})</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={compareHref}
                  className="ios-glass-pill control-button rounded-xl text-xs font-bold"
                >
                  ⚖️ Bandingkan Top 4
                </Link>
                <Link
                  href={activeMode === "swing" ? "/?grup=swing" : "/seleksi-investasi"}
                  className="ios-glass-pill control-button rounded-xl text-xs font-semibold"
                >
                  Lihat Daftar Lengkap →
                </Link>
              </div>
            </div>

            {/* 4 Big Style Tabs */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {MODE_TABS.map((tab) => {
                const isActive = activeMode === tab.id;
                const count =
                  tab.id === "swing"
                    ? data.swing.length
                    : tab.id === "fundamental"
                    ? data.fundamental.length
                    : tab.id === "dividen"
                    ? data.dividen.length
                    : data.valuasi.length;
                const isSuggested = data.advice.preferredMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setMode(tab.id);
                      setUserPickedMode(true);
                    }}
                    className={`relative flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition ${
                      isActive
                        ? "crystal-active shadow-sm"
                        : "ios-glass-subtle hover:bg-white/80 dark:hover:bg-white/10"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="text-base">{tab.icon}</span>
                      <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-black dark:bg-white/10">
                        {count} saham
                      </span>
                    </div>
                    <span className="text-xs font-extrabold leading-tight">{tab.label}</span>
                    {isSuggested && (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                        ★ Cocok dg pasar hari ini
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Interactive Lot & Rupiah Risk Calculator (visible across all 4 tabs) */}
            <div className="ios-glass-subtle flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-extrabold">🧮 Kalkulator Ukuran Lot &amp; Risiko</p>
                  <div className="inline-flex rounded-full bg-black/5 p-0.5 dark:bg-white/10">
                    <button
                      type="button"
                      onClick={() => setSizingMode("budget")}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold transition ${
                        sizingMode === "budget"
                          ? "bg-white text-zinc-900 shadow-xs dark:bg-white/20 dark:text-white"
                          : "text-zinc-500 hover:text-foreground dark:text-zinc-400"
                      }`}
                    >
                      💰 Mode Modal
                    </button>
                    <button
                      type="button"
                      onClick={() => setSizingMode("risk")}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold transition ${
                        sizingMode === "risk"
                          ? "bg-white text-zinc-900 shadow-xs dark:bg-white/20 dark:text-white"
                          : "text-zinc-500 hover:text-foreground dark:text-zinc-400"
                      }`}
                    >
                      🛡️ Mode Batas Rugi Maks
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {sizingMode === "budget"
                    ? "Masukkan modal per saham untuk langsung menghitung jumlah lot, potensi profit (Target 2), dan batas risiko (SL)."
                    : "Masukkan batas rugi maksimal jika terkena SL — sistem otomatis menghitung jumlah lot aman agar kerugian tidak melebihi batas Anda."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(sizingMode === "budget" ? BUDGET_PRESETS : RISK_PRESETS).map((preset) => {
                  const activeVal = sizingMode === "budget" ? budget : maxRisk;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() =>
                        sizingMode === "budget" ? setBudget(preset.value) : setMaxRisk(preset.value)
                      }
                      className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
                        activeVal === preset.value
                          ? "crystal-primary"
                          : "ios-glass-pill text-zinc-600 hover:text-foreground dark:text-zinc-300"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                <label className="flex items-center gap-1 rounded-xl border border-zinc-200/80 bg-white/80 px-2.5 py-1 text-xs font-bold dark:border-white/15 dark:bg-zinc-900/70">
                  <span className="text-zinc-400">Rp</span>
                  <input
                    type="number"
                    min={sizingMode === "budget" ? 100000 : 25000}
                    step={sizingMode === "budget" ? 500000 : 50000}
                    value={sizingMode === "budget" ? budget : maxRisk}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n >= 0) {
                        if (sizingMode === "budget") setBudget(n);
                        else setMaxRisk(n);
                      }
                    }}
                    aria-label={
                      sizingMode === "budget"
                        ? "Modal per saham dalam Rupiah"
                        : "Batas rugi maksimal per transaksi dalam Rupiah"
                    }
                    className="w-24 bg-transparent text-right font-bold tabular-nums outline-none"
                  />
                </label>
              </div>
            </div>

            {/* STOCK CARDS GRID */}
            {activeMode === "swing" ? (
              data.swing.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {data.swing.map((item, idx) => (
                    <SwingActionCard
                      key={item.kode}
                      item={item}
                      rank={idx + 1}
                      sizingMode={sizingMode}
                      budget={budget}
                      maxRisk={maxRisk}
                    />
                  ))}
                </div>
              ) : (
                <div className="ios-glass-subtle rounded-2xl p-6 text-center space-y-2">
                  <p className="text-sm font-bold">Belum ada kandidat Swing dengan probabilitas tinggi saat ini.</p>
                  <p className="text-xs text-zinc-500">
                    Coba beralih ke tab <strong>Investasi Fundamental</strong> atau <strong>Pemburu Dividen</strong> di atas.
                  </p>
                </div>
              )
            ) : activeInvestItems.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {activeInvestItems.map((item, idx) => (
                  <InvestActionCard
                    key={item.kode}
                    item={item}
                    rank={idx + 1}
                    mode={activeMode}
                    sizingMode={sizingMode}
                    budget={budget}
                    maxRisk={maxRisk}
                  />
                ))}
              </div>
            ) : (
              <div className="ios-glass-subtle rounded-2xl p-6 text-center text-xs text-zinc-500">
                Belum ada kandidat yang memenuhi cakupan data pada kategori ini.
              </div>
            )}
          </Card>

          {/* SECTION 3: RADAR BERITA & ARUS DANA */}
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Left: Katalis Positif & Akumulasi Dana */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-black text-emerald-600 dark:text-emerald-400">
                    3
                  </span>
                  <h2 className="text-base font-extrabold tracking-tight">Katalis Positif &amp; Arus Dana Masuk</h2>
                </div>
                <Link href="/pasar" className="text-xs font-bold text-[#9A83FF] hover:underline">
                  Semua Berita →
                </Link>
              </div>

              {/* News Catalysts */}
              {data.catalysts.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    🟢 Berita Sentimen Positif (Katalis)
                  </p>
                  {data.catalysts.map((news) => (
                    <div
                      key={`${news.kode}-${news.url}`}
                      className="ios-glass-subtle rounded-2xl p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/saham/${news.kode}`}
                          className="flex items-center gap-2 font-extrabold text-sm hover:text-[#9A83FF]"
                        >
                          <StockLogo kode={news.kode} size="xs" />
                          <span>{news.kode}</span>
                          {news.harga != null && (
                            <span className="text-xs font-bold text-zinc-500 tabular-nums">{rp(news.harga)}</span>
                          )}
                        </Link>
                        {news.perubahan_pct != null && (
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              news.perubahan_pct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {pct(news.perubahan_pct)}
                          </span>
                        )}
                      </div>
                      <a
                        href={news.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-xs font-semibold leading-snug hover:underline"
                      >
                        {news.headline}
                      </a>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {news.publisher} · {news.reason}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Top Money Flow */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  💧 Akumulasi / Tekanan Beli Terkuat
                </p>
                {data.accumulation.length > 0 ? (
                  <div className="divide-y divide-zinc-200/60 rounded-2xl ios-glass-subtle px-3 dark:divide-white/10">
                    {data.accumulation.map((flow) => (
                      <div key={flow.kode} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                        <Link
                          href={`/saham/${flow.kode}`}
                          className="flex min-w-0 items-center gap-2 hover:text-[#9A83FF]"
                        >
                          <StockLogo kode={flow.kode} size="xs" />
                          <div className="min-w-0">
                            <p className="font-extrabold">{flow.kode}</p>
                            <p className="truncate text-[11px] text-zinc-500">{flow.nama}</p>
                          </div>
                        </Link>
                        <div className="flex shrink-0 items-center gap-2 text-right">
                          <div>
                            <p className="font-bold tabular-nums">{flow.harga != null ? rp(flow.harga) : "—"}</p>
                            <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                              {flow.foreign_status ?? (flow.cmf != null ? `CMF +${flow.cmf.toFixed(2)}` : "Likuid")}
                            </p>
                          </div>
                          <StarButton kode={flow.kode} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">Belum ada sinyal akumulasi menonjol pada snapshot ini.</p>
                )}
              </div>
            </Card>

            {/* Right: Radar Waspada / Risiko */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-full bg-rose-500/15 text-xs font-black text-rose-600 dark:text-rose-400">
                    !
                  </span>
                  <h2 className="text-base font-extrabold tracking-tight">Radar Waspada — Cek Sebelum Beli</h2>
                </div>
                <span className="rounded-full bg-rose-500/10 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-600 dark:text-rose-400">
                  Hindari FOMO
                </span>
              </div>

              {data.risks.length > 0 ? (
                <div className="space-y-2.5">
                  {data.risks.map((risk) => (
                    <div
                      key={`${risk.kode}-${risk.url}`}
                      className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/saham/${risk.kode}`}
                          className="flex items-center gap-2 font-extrabold text-sm hover:text-rose-500"
                        >
                          <StockLogo kode={risk.kode} size="xs" />
                          <span>{risk.kode}</span>
                          {risk.harga != null && (
                            <span className="text-xs font-bold text-zinc-500 tabular-nums">{rp(risk.harga)}</span>
                          )}
                        </Link>
                        {risk.perubahan_pct != null && (
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              risk.perubahan_pct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {pct(risk.perubahan_pct)}
                          </span>
                        )}
                      </div>
                      <a
                        href={risk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-xs font-semibold leading-snug hover:underline"
                      >
                        {risk.headline}
                      </a>
                      <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80">
                        {risk.publisher} · {risk.reason}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="ios-glass-subtle rounded-2xl p-4 text-xs text-zinc-600 dark:text-zinc-400">
                  Tidak ada berita risiko ekstrem (suspensi/rugi berat/gagal bayar) yang terdeteksi pada pemindaian berita terbaru. Tetap cek chart &amp; volume sebelum entry.
                </div>
              )}

              {/* 30-Second Safety Checklist */}
              <div className="rounded-2xl border border-[#9A83FF]/25 bg-[#9A83FF]/[0.06] p-4 space-y-2.5">
                <p className="text-xs font-extrabold text-[#7B61FF] dark:text-[#BBA8FF]">
                  ✅ Checklist 30 Detik Sebelum Klik Beli di Sekuritas
                </p>
                <ol className="space-y-1.5 text-xs text-zinc-700 dark:text-zinc-300 list-decimal list-inside">
                  <li>
                    Klik <strong>Chart &amp; Detail</strong> → pastikan harga dekat area support/entry, bukan sudah melonjak jauh.
                  </li>
                  <li>
                    Uji dulu di <strong>🧪 Simulasi</strong> kalau masih ragu, atau bagi pembelian jadi 2–3 cicilan.
                  </li>
                  <li>
                    Selalu siapkan batas <strong>Stop Loss (SL)</strong> &amp; pasang <strong>Alert Harga</strong> agar profit terlindungi.
                  </li>
                </ol>
              </div>
            </Card>
          </div>

          {/* SECTION 4: PINTASAN CEPAT SEMUA FITUR */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold tracking-tight">Butuh Analisa Lebih Dalam? Buka Fitur Lengkap</h2>
              <span className="text-[11px] text-zinc-500">Semua tetap tersedia 1 klik</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {[
                { href: "/", icon: "📊", label: "Screener Lengkap" },
                { href: "/seleksi-investasi", icon: "🏛️", label: "Seleksi Investasi" },
                { href: "/bandingkan", icon: "⚖️", label: "Bandingkan" },
                { href: "/kalender", icon: "📅", label: "Kalender Dividen" },
                { href: "/simulasi", icon: "🧪", label: "Simulasi Paper" },
                { href: "/portofolio", icon: "💼", label: "Portofolio" },
                { href: "/crypto", icon: "🪙", label: "Kripto Binance" },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="ios-glass-subtle flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-bold transition hover:bg-white dark:hover:bg-white/10"
                >
                  <span>{link.icon}</span>
                  <span className="truncate">{link.label}</span>
                </Link>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Disclaimer: Investara menyajikan penyaringan data kuantitatif &amp; berita publik sebagai alat bantu riset, bukan nasihat keuangan atau jaminan keuntungan. Keputusan jual/beli sepenuhnya berada pada pengguna.
            </p>
          </Card>
        </>
      )}
    </main>
  );
}

function ConfluenceStrip({ confluence }: { confluence: ConfluenceSummary }) {
  const toneCls =
    confluence.tone === "good"
      ? "border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-800 dark:text-emerald-300"
      : confluence.tone === "bad"
      ? "border-rose-500/30 bg-rose-500/[0.08] text-rose-700 dark:text-rose-300"
      : "border-amber-500/25 bg-amber-500/[0.06] text-amber-800 dark:text-amber-300";

  return (
    <div className={`rounded-xl border px-2.5 py-2 space-y-1.5 ${toneCls}`}>
      <p className="text-[10px] font-extrabold leading-tight">{confluence.verdict}</p>
      <div className="grid grid-cols-4 gap-1">
        {confluence.pillars.map((p) => (
          <span
            key={p.key}
            title={p.note}
            className={`inline-flex items-center justify-center gap-0.5 rounded-lg px-1 py-0.5 text-[9px] font-bold ${
              p.status === "good"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : p.status === "bad"
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                : p.status === "warn"
                ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                : "bg-black/5 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
            }`}
          >
            <span>{p.status === "good" ? "✓" : p.status === "bad" ? "✕" : p.status === "warn" ? "!" : "•"}</span>
            <span>{p.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function QuickAlertPanel({
  kode,
  entryLow,
  tp2Price,
  slPrice,
}: {
  kode: string;
  entryLow: number;
  tp2Price: number;
  slPrice: number;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; needsLogin?: boolean } | null>(null);

  const createAlert = async (kind: "entry" | "tp" | "sl", kondisi: "DIATAS" | "DIBAWAH", target: number, catatan: string) => {
    setSaving(kind);
    setMsg(null);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kode, kondisi, target_harga: target, catatan }),
      });
      if (res.status === 401) {
        setMsg({ ok: false, text: "Login dulu untuk menyimpan alert harga.", needsLogin: true });
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        setMsg({ ok: false, text: j?.error ?? "Gagal memasang alert." });
        return;
      }
      window.dispatchEvent(new Event("investara-alert-inbox-updated"));
      setMsg({ ok: true, text: `✓ Alert ${kode} (${rp(target)}) aktif!` });
    } catch {
      setMsg({ ok: false, text: "Gagal terhubung ke server alert." });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full rounded-xl px-2 py-1.5 text-center text-[11px] font-bold transition ${
          open
            ? "border border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300"
            : "ios-glass-pill hover:bg-white dark:hover:bg-white/10"
        }`}
      >
        {open ? "✕ Tutup Alert Cepat" : "🔔 Pasang Alert 1-Klik"}
      </button>

      {open && (
        <div className="rounded-xl border border-zinc-200/70 bg-white/80 p-2 space-y-1.5 dark:border-white/10 dark:bg-black/30">
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              disabled={saving !== null}
              onClick={() => void createAlert("entry", "DIBAWAH", entryLow, `Antre Entry ${kode} dari Kompas Saham`)}
              className="rounded-lg bg-blue-500/10 px-1.5 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-500/20 disabled:opacity-50 dark:text-blue-300"
            >
              {saving === "entry" ? "..." : `Entry ≤ ${num(entryLow, 0)}`}
            </button>
            <button
              type="button"
              disabled={saving !== null}
              onClick={() => void createAlert("tp", "DIATAS", tp2Price, `Target Profit ${kode} dari Kompas Saham`)}
              className="rounded-lg bg-emerald-500/10 px-1.5 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
            >
              {saving === "tp" ? "..." : `TP ≥ ${num(tp2Price, 0)}`}
            </button>
            <button
              type="button"
              disabled={saving !== null}
              onClick={() => void createAlert("sl", "DIBAWAH", slPrice, `Batas Stop Loss ${kode} dari Kompas Saham`)}
              className="rounded-lg bg-rose-500/10 px-1.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-500/20 disabled:opacity-50 dark:text-rose-300"
            >
              {saving === "sl" ? "..." : `SL ≤ ${num(slPrice, 0)}`}
            </button>
          </div>
          {msg && (
            <p
              className={`text-[10px] font-bold ${
                msg.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {msg.text}{" "}
              {msg.needsLogin && (
                <Link href="/alerts" className="underline">
                  Buka Halaman Alert →
                </Link>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function buildSimulasiUrl(params: {
  kode: string;
  nama: string;
  entryPrice: number;
  lots: number;
  tp1Pct: number;
  tp2Pct: number;
  slPct: number;
  score: number;
  note: string;
}): string {
  const qs = new URLSearchParams({
    beli: params.kode,
    nama: params.nama,
    entry: String(params.entryPrice),
    lot: String(Math.max(1, params.lots)),
    tp1: String(Number(params.tp1Pct.toFixed(1))),
    tp2: String(Number(params.tp2Pct.toFixed(1))),
    sl: String(Number(params.slPct.toFixed(1))),
    score: String(Math.round(params.score)),
    note: params.note,
  });
  return `/simulasi?${qs.toString()}`;
}

function SwingActionCard({
  item,
  rank,
  sizingMode,
  budget,
  maxRisk,
}: {
  item: ActionHubSwingItem;
  rank: number;
  sizingMode: PositionSizingMode;
  budget: number;
  maxRisk: number;
}) {
  const pos = useMemo(
    () =>
      sizingMode === "risk"
        ? calculateRiskBasedPositionPlan(
            maxRisk,
            item.plan.entryHigh,
            item.plan.tp1Price,
            item.plan.tp2Price,
            item.plan.slPrice
          )
        : calculatePositionPlan(
            budget,
            item.plan.entryHigh,
            item.plan.tp1Price,
            item.plan.tp2Price,
            item.plan.slPrice
          ),
    [budget, maxRisk, sizingMode, item.plan.entryHigh, item.plan.slPrice, item.plan.tp1Price, item.plan.tp2Price]
  );

  const simulasiHref = buildSimulasiUrl({
    kode: item.kode,
    nama: item.nama,
    entryPrice: item.plan.entryHigh,
    lots: pos.lots || 1,
    tp1Pct: item.plan.tp1Pct,
    tp2Pct: item.plan.tp2Pct,
    slPct: item.plan.slPct,
    score: item.swing_prob ?? 80,
    note: `Kompas Saham Swing — ${item.confluence.verdict}`,
  });

  return (
    <article className="ios-glass-subtle flex flex-col justify-between gap-3 rounded-2xl p-4 border border-zinc-200/70 dark:border-white/10">
      <div className="space-y-2.5">
        {/* Top Row */}
        <div className="flex items-start justify-between gap-2">
          <Link href={`/saham/${item.kode}`} className="flex min-w-0 items-center gap-2.5 group">
            <StockLogo kode={item.kode} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-black text-zinc-400">#{rank}</span>
                <span className="text-sm font-black group-hover:text-[#9A83FF]">{item.kode}</span>
                {item.swing_tier === "SUPER" && (
                  <span className="rounded-full bg-[#9A83FF] px-1.5 py-0.5 text-[9px] font-black text-white">
                    SUPER
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{item.nama}</p>
            </div>
          </Link>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="text-right">
              <p className="text-sm font-black tabular-nums">{rp(item.harga)}</p>
              {item.perubahan_pct != null && (
                <p
                  className={`text-[11px] font-bold tabular-nums ${
                    item.perubahan_pct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {pct(item.perubahan_pct)}
                </p>
              )}
            </div>
            <StarButton kode={item.kode} />
          </div>
        </div>

        {/* 4-Pillar Confluence Verdict */}
        <ConfluenceStrip confluence={item.confluence} />

        {/* Status & Probability Strip */}
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
          <span className={`rounded-full border px-2 py-0.5 ${item.plan.statusBadge}`}>
            {item.plan.statusLabel}
          </span>
          {item.swing_prob != null && (
            <span className="rounded-full bg-zinc-200/70 px-2 py-0.5 dark:bg-white/10">
              Skor {Math.round(item.swing_prob)}%
            </span>
          )}
          <span className="rounded-full bg-zinc-200/70 px-2 py-0.5 dark:bg-white/10">
            R:R {item.plan.riskRewardRatio}
          </span>
        </div>

        {/* Actionable Price Plan Box */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-white/70 p-2.5 text-center dark:bg-black/25">
          <div>
            <p className="text-[10px] font-bold text-zinc-500">Area Entry</p>
            <p className="text-[11px] font-black tabular-nums">
              {rp(item.plan.entryLow)}–{rp(item.plan.entryHigh)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">Target (TP1/TP2)</p>
            <p className="text-[11px] font-black tabular-nums text-emerald-700 dark:text-emerald-300">
              {rp(item.plan.tp1Price)} / {rp(item.plan.tp2Price)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">Stop Loss</p>
            <p className="text-[11px] font-black tabular-nums text-rose-700 dark:text-rose-300">
              {rp(item.plan.slPrice)}
            </p>
          </div>
        </div>

        {/* Concrete Lot & Rupiah Outcome */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/60 px-2.5 py-2 text-[11px] dark:border-white/10">
          <span className="font-bold">
            {pos.lots > 0
              ? `${pos.lots} Lot (${rp(pos.usedCapital)})`
              : sizingMode === "risk"
              ? "Batas rugi < risiko 1 Lot"
              : "Modal < 1 Lot"}
          </span>
          {pos.lots > 0 && (
            <span className="tabular-nums">
              <strong className="text-emerald-600 dark:text-emerald-400">+{rp(pos.estProfitTp2)}</strong>
              <span className="mx-1 text-zinc-400">/</span>
              <strong className="text-rose-600 dark:text-rose-400">-{rp(pos.estLossSl)}</strong>
            </span>
          )}
        </div>

        {/* Concise Reasons */}
        <ul className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
          {item.reasons.slice(0, 2).map((reason) => (
            <li key={reason} className="flex items-start gap-1.5">
              <span className="text-[#9A83FF]">•</span>
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Action Buttons + 1-Click Alert */}
      <div className="space-y-1.5 pt-1">
        <div className="grid grid-cols-3 gap-1.5">
          <Link
            href={`/saham/${item.kode}`}
            className="crystal-primary rounded-xl px-2 py-2 text-center text-[11px] font-bold"
          >
            📈 Chart
          </Link>
          <Link
            href={simulasiHref}
            className="ios-glass-pill rounded-xl px-2 py-2 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
          >
            🧪 Simulasi
          </Link>
          <button
            type="button"
            onClick={() =>
              openAiForStock(
                item.kode,
                `Kandidat Swing (${item.confluence.verdict}) dengan area entry ${rp(item.plan.entryLow)}-${rp(item.plan.entryHigh)}, TP2 ${rp(item.plan.tp2Price)}, SL ${rp(item.plan.slPrice)}`
              )
            }
            className="ios-glass-pill rounded-xl px-2 py-2 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
          >
            🤖 Tanya AI
          </button>
        </div>
        <QuickAlertPanel
          kode={item.kode}
          entryLow={item.plan.entryLow}
          tp2Price={item.plan.tp2Price}
          slPrice={item.plan.slPrice}
        />
      </div>
    </article>
  );
}

function InvestActionCard({
  item,
  rank,
  mode,
  sizingMode,
  budget,
  maxRisk,
}: {
  item: ActionHubInvestItem;
  rank: number;
  mode: Exclude<ActionHubMode, "swing">;
  sizingMode: PositionSizingMode;
  budget: number;
  maxRisk: number;
}) {
  const exDateStr = formatExDate(item.ex_akan);
  const modeLabel =
    mode === "dividen" ? "Dividen" : mode === "valuasi" ? "Valuasi Murah" : "Fundamental Seimbang";

  const pos = useMemo(() => {
    if (!item.plan) return null;
    return sizingMode === "risk"
      ? calculateRiskBasedPositionPlan(
          maxRisk,
          item.plan.entryHigh,
          item.plan.tp1Price,
          item.plan.tp2Price,
          item.plan.slPrice
        )
      : calculatePositionPlan(
          budget,
          item.plan.entryHigh,
          item.plan.tp1Price,
          item.plan.tp2Price,
          item.plan.slPrice
        );
  }, [budget, maxRisk, sizingMode, item.plan]);

  const simulasiHref = item.plan
    ? buildSimulasiUrl({
        kode: item.kode,
        nama: item.nama,
        entryPrice: item.plan.entryHigh,
        lots: pos?.lots || 1,
        tp1Pct: item.plan.tp1Pct,
        tp2Pct: item.plan.tp2Pct,
        slPct: item.plan.slPct,
        score: item.score,
        note: `Kompas Saham ${modeLabel} — ${item.confluence.verdict}`,
      })
    : "/simulasi";

  return (
    <article className="ios-glass-subtle flex flex-col justify-between gap-3 rounded-2xl p-4 border border-zinc-200/70 dark:border-white/10">
      <div className="space-y-2.5">
        {/* Top Row */}
        <div className="flex items-start justify-between gap-2">
          <Link href={`/saham/${item.kode}`} className="flex min-w-0 items-center gap-2.5 group">
            <StockLogo kode={item.kode} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-black text-zinc-400">#{rank}</span>
                <span className="text-sm font-black group-hover:text-[#9A83FF]">{item.kode}</span>
                <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-black text-emerald-700 dark:text-emerald-300">
                  Skor {item.score}
                </span>
              </div>
              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                {item.nama} {item.sektor ? `· ${item.sektor}` : ""}
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="text-right">
              <p className="text-sm font-black tabular-nums">{item.harga != null ? rp(item.harga) : "—"}</p>
              <p className="text-[10px] text-zinc-500">{item.nilai != null ? `Val ${compact(item.nilai)}` : ""}</p>
            </div>
            <StarButton kode={item.kode} />
          </div>
        </div>

        {/* 4-Pillar Confluence Verdict */}
        <ConfluenceStrip confluence={item.confluence} />

        {/* Key Fundamental Metrics */}
        <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-white/70 p-2 text-center dark:bg-black/25">
          <div>
            <p className="text-[10px] font-bold text-zinc-500">ROE</p>
            <p className="text-xs font-black tabular-nums">
              {item.roe != null ? `${num(item.roe, 1)}%` : "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-zinc-500">PER</p>
            <p className="text-xs font-black tabular-nums">
              {item.per != null ? `${num(item.per, 1)}x` : "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-zinc-500">PBV</p>
            <p className="text-xs font-black tabular-nums">
              {item.pbv != null ? `${num(item.pbv, 2)}x` : "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">Dividen</p>
            <p className="text-xs font-black tabular-nums text-emerald-700 dark:text-emerald-300">
              {item.yield_pct != null ? `${num(item.yield_pct, 1)}%` : "—"}
            </p>
          </div>
        </div>

        {/* Entry, Target (TP1/TP2), and Stop Loss Box */}
        {item.plan && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-emerald-500/20 bg-white/75 p-2.5 text-center dark:bg-black/30">
              <div>
                <p className="text-[10px] font-bold text-zinc-500">Area Entry</p>
                <p className="text-[11px] font-black tabular-nums">
                  {rp(item.plan.entryLow)}–{rp(item.plan.entryHigh)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                  Target (+{num(item.plan.tp2Pct, 1)}%)
                </p>
                <p className="text-[11px] font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                  {rp(item.plan.tp1Price)} / {rp(item.plan.tp2Price)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                  Batas Risiko
                </p>
                <p className="text-[11px] font-black tabular-nums text-rose-700 dark:text-rose-300">
                  {rp(item.plan.slPrice)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
              <span className="truncate">{item.plan.basis}</span>
              <span className="shrink-0 rounded-full bg-zinc-200/70 px-2 py-0.5 font-bold text-foreground dark:bg-white/10">
                R:R {item.plan.riskRewardRatio}
              </span>
            </div>

            {pos && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/60 px-2.5 py-1.5 text-[11px] dark:border-white/10">
                <span className="font-bold">
                  {pos.lots > 0
                    ? `${pos.lots} Lot (${rp(pos.usedCapital)})`
                    : sizingMode === "risk"
                    ? "Batas rugi < risiko 1 Lot"
                    : "Modal < 1 Lot"}
                </span>
                {pos.lots > 0 && (
                  <span className="tabular-nums">
                    <strong className="text-emerald-600 dark:text-emerald-400">+{rp(pos.estProfitTp2)}</strong>
                    <span className="mx-1 text-zinc-400">/</span>
                    <strong className="text-rose-600 dark:text-rose-400">-{rp(pos.estLossSl)}</strong>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {exDateStr && (
          <p className="rounded-lg bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            📅 Jadwal Ex-Date Dividen: {exDateStr}
          </p>
        )}

        {/* Reasons */}
        <ul className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
          {item.reasons.slice(0, 2).map((reason) => (
            <li key={reason} className="flex items-start gap-1.5">
              <span className="text-[#9A83FF]">•</span>
              <span>{reason}</span>
            </li>
          ))}
        </ul>

        {item.flags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {item.flags.map((flag) => (
              <span
                key={flag}
                className="rounded-lg bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
              >
                ⚠ {flag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Action Buttons + 1-Click Alert */}
      <div className="space-y-1.5 pt-1">
        <div className="grid grid-cols-3 gap-1.5">
          <Link
            href={`/saham/${item.kode}`}
            className="crystal-primary rounded-xl px-2 py-2 text-center text-[11px] font-bold"
          >
            📈 Chart
          </Link>
          <Link
            href={simulasiHref}
            className="ios-glass-pill rounded-xl px-2 py-2 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
          >
            🧪 Simulasi
          </Link>
          <button
            type="button"
            onClick={() =>
              openAiForStock(
                item.kode,
                `Kandidat ${modeLabel} (${item.confluence.verdict}, skor ${item.score}/100, ROE ${item.roe != null ? num(item.roe, 1) + "%" : "N/A"}, PER ${item.per != null ? num(item.per, 1) + "x" : "N/A"}, Yield ${item.yield_pct != null ? num(item.yield_pct, 1) + "%" : "N/A"})${item.plan ? ` dengan Area Entry ${rp(item.plan.entryLow)}-${rp(item.plan.entryHigh)}, Target ${rp(item.plan.tp1Price)}/${rp(item.plan.tp2Price)}, Batas Risiko ${rp(item.plan.slPrice)}` : ""}`
              )
            }
            className="ios-glass-pill rounded-xl px-2 py-2 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
          >
            🤖 Tanya AI
          </button>
        </div>
        {item.plan && (
          <QuickAlertPanel
            kode={item.kode}
            entryLow={item.plan.entryLow}
            tp2Price={item.plan.tp2Price}
            slPrice={item.plan.slPrice}
          />
        )}
      </div>
    </article>
  );
}
