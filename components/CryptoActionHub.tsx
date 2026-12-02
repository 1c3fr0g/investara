"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  calculateCryptoPosition,
  type CryptoActionHubResponse,
  type CryptoHubCandidate,
  type CryptoHubMode,
  type CryptoValidity,
} from "@/lib/cryptoActionHub";
import { num, pct, rp } from "@/lib/format";
import { CoinIcon } from "./CoinIcon";
import { Card } from "./ui";

const CRYPTO_TABS: { id: CryptoHubMode; icon: string; label: string; desc: string }[] = [
  {
    id: "momentum",
    icon: "🚀",
    label: "Breakout Momentum",
    desc: "Koin Binance likuid yang sedang menguat sehat (+1.5% s/d +22%) tanpa terlalu parabolik.",
  },
  {
    id: "rebound",
    icon: "🔄",
    label: "Rebound Oversold",
    desc: "Koin likuid yang terkoreksi mendekati support 24 jam — potensi pantulan jangka pendek.",
  },
  {
    id: "volume",
    icon: "💧",
    label: "Volume Leader",
    desc: "Arus likuiditas tertinggi di Binance Spot dengan spread tipis & eksekusi cepat.",
  },
  {
    id: "bluechip",
    icon: "🏛️",
    label: "Blue-Chip Trend",
    desc: "Koin utama kapitalisasi besar (BTC, ETH, SOL, BNB, dll.) untuk akumulasi tren 7 hari.",
  },
];

const USD_BUDGET_PRESETS = [
  { label: "$100", value: 100 },
  { label: "$250", value: 250 },
  { label: "$500", value: 500 },
  { label: "$1,000", value: 1000 },
] as const;

const USD_RISK_PRESETS = [
  { label: "$10", value: 10 },
  { label: "$25", value: 25 },
  { label: "$50", value: 50 },
  { label: "$100", value: 100 },
] as const;

const wibDateTime = new Intl.DateTimeFormat("id-ID", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

function formatWib(ts: number | null | undefined): string {
  if (!ts) return "—";
  try {
    return `${wibDateTime.format(new Date(ts))} WIB`;
  } catch {
    return "—";
  }
}

function formatUsd(price: number | null | undefined): string {
  if (price == null || !Number.isFinite(price)) return "—";
  if (price >= 1000) return `$${price.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (price >= 1) return `$${price.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  if (price >= 0.01) return `$${price.toFixed(5)}`;
  return `$${price.toFixed(7)}`;
}

function formatVolUsd(vol: number | null | undefined): string {
  if (vol == null || !Number.isFinite(vol) || vol <= 0) return "—";
  if (vol >= 1e9) return `$${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `$${(vol / 1e6).toFixed(1)}M`;
  return `$${(vol / 1e3).toFixed(0)}K`;
}

function formatQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return "0";
  if (qty >= 1000) return qty.toLocaleString("id-ID", { maximumFractionDigits: 1 });
  if (qty >= 1) return qty.toLocaleString("id-ID", { maximumFractionDigits: 3 });
  return qty.toLocaleString("id-ID", { maximumFractionDigits: 6 });
}

function openAiCrypto(symbol: string, contextText: string) {
  window.dispatchEvent(
    new CustomEvent("open-ai-chat", {
      detail: {
        asset: symbol,
        type: "crypto",
        initialPrompt: `Analisa koin kripto ${symbol} secara ringkas dan praktis: ${contextText}. Jelaskan peluang, risiko volatilitas, area support/entry, dan Stop Loss realistis.`,
      },
    })
  );
}

export function CryptoActionHub() {
  const [data, setData] = useState<CryptoActionHubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [mode, setMode] = useState<CryptoHubMode>("momentum");
  const [userPickedMode, setUserPickedMode] = useState(false);
  const [sizingMode, setSizingMode] = useState<"budget" | "risk">("budget");
  const [budgetUsd, setBudgetUsd] = useState(250);
  const [maxRiskUsd, setMaxRiskUsd] = useState(25);

  useEffect(() => {
    const controller = new AbortController();
    const url = refreshTick > 0 ? "/api/crypto/kompas?refresh=1" : "/api/crypto/kompas";
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json()) as CryptoActionHubResponse & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Gagal memuat Kompas Kripto.");
        if (!controller.signal.aborted) {
          setData(json);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Gagal memuat data kripto.");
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

  const activeMode: CryptoHubMode = useMemo(() => {
    if (userPickedMode || !data) return mode;
    return data.advice.preferredMode;
  }, [data, mode, userPickedMode]);

  const activeList: CryptoHubCandidate[] = useMemo(() => {
    if (!data) return [];
    return data[activeMode] ?? [];
  }, [activeMode, data]);

  const activeValidity: CryptoValidity | null = data?.validity?.[activeMode] ?? null;
  const activeTabMeta = CRYPTO_TABS.find((t) => t.id === activeMode) ?? CRYPTO_TABS[0];

  const fgVal = data?.fearGreed.value ?? null;
  const fgBadgeCls =
    fgVal != null && fgVal <= 30
      ? "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300"
      : fgVal != null && fgVal >= 70
      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
      : "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300";

  return (
    <main className="screen-shell screen-section space-y-5">
      <header className="crystal-intro flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full ios-glass-pill px-3 py-1 text-[11px] font-bold text-[#9A83FF] mb-2">
            <span>🧭</span>
            <span>KOMPAS KRIPTO BINANCE 24/7</span>
          </div>
          <h1 className="crystal-title">Kompas Kripto — Peluang &amp; Rencana Entry</h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Menyaring seluruh koin Spot Binance real-time menjadi 4 strategi siap pakai lengkap dengan <strong>Area Entry, TP1/TP2, Stop Loss, dan kalkulator USDT/IDR</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              openAiCrypto(
                activeList[0]?.symbol ?? "BTC",
                `Kondisi Fear & Greed ${data?.fearGreed.value ?? "-"}/100. Kandidat teratas: ${activeList.slice(0, 4).map((c) => c.symbol).join(", ")}`
              )
            }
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
            {refreshing ? "Memperbarui..." : "↻ Segarkan Live"}
          </button>
        </div>
      </header>

      {error && (
        <Card className="border border-rose-500/30 bg-rose-500/5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{error}</p>
            <button type="button" onClick={triggerRefresh} className="crystal-primary control-button rounded-xl text-xs font-bold">
              Coba Lagi
            </button>
          </div>
        </Card>
      )}

      {loading && !data && (
        <Card className="animate-pulse space-y-3">
          <div className="h-6 w-56 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-24 w-full rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70" />
        </Card>
      )}

      {data && (
        <>
          {/* SECTION 1: KOMPAS PASAR KRIPTO */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#9A83FF]/15 text-xs font-black text-[#9A83FF]">
                  1
                </span>
                <h2 className="text-base font-extrabold tracking-tight">Kompas Pasar Kripto 24/7</h2>
              </div>
              <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {data.universeCount} koin Binance aktif · Update {formatWib(data.updatedAt)}
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-12">
              <div className="ios-glass-subtle rounded-2xl p-4 md:col-span-4 flex flex-col justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Bitcoin (BTC / USDT)</p>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black tabular-nums">{formatUsd(data.btc.priceUsd)}</span>
                  {data.btc.change24h != null && (
                    <span
                      className={`text-xs font-extrabold tabular-nums ${
                        data.btc.change24h >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {pct(data.btc.change24h)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500 tabular-nums">
                  ≈ {data.btc.priceIdr != null ? rp(data.btc.priceIdr) : "—"}
                </p>
              </div>

              <div className="ios-glass-subtle rounded-2xl p-4 md:col-span-8 flex flex-col justify-between gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold">{data.advice.headline}</span>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${fgBadgeCls}`}>
                    Fear &amp; Greed: {data.fearGreed.value ?? "—"} ({data.fearGreed.sentiment})
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{data.advice.actionTip}</p>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="rounded-lg bg-zinc-200/70 px-2 py-0.5 font-semibold dark:bg-white/10">
                    Saran risiko maks: {data.advice.maxRiskPerTradePct}% / posisi
                  </span>
                  <Link href="/crypto" className="font-bold text-[#9A83FF] hover:underline">
                    Lihat Semua {data.universeCount} Koin →
                  </Link>
                  <Link href="/crypto/heatmap" className="font-bold text-[#9A83FF] hover:underline">
                    Heatmap Kripto →
                  </Link>
                </div>
              </div>
            </div>
          </Card>

          {/* SECTION 2: 4 TAB STRATEGI KRIPTO */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#9A83FF]/15 text-xs font-black text-[#9A83FF]">
                  2
                </span>
                <div>
                  <h2 className="text-base font-extrabold tracking-tight">Pilih Strategi — Kandidat Kripto Teratas</h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{activeTabMeta.desc}</p>
                </div>
              </div>
              <Link
                href="/crypto/bandingkan"
                className="ios-glass-pill control-button rounded-xl text-xs font-bold"
              >
                ⚖️ Bandingkan Koin
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CRYPTO_TABS.map((tab) => {
                const isActive = activeMode === tab.id;
                const count = data[tab.id].length;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setMode(tab.id);
                      setUserPickedMode(true);
                    }}
                    className={`flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition ${
                      isActive ? "crystal-active shadow-sm" : "ios-glass-subtle hover:bg-white/80 dark:hover:bg-white/10"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="text-base">{tab.icon}</span>
                      <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-black dark:bg-white/10">
                        {count} koin
                      </span>
                    </div>
                    <span className="text-xs font-extrabold">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Timestamp & Validity Banner */}
            {activeValidity && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#9A83FF]/25 bg-[#9A83FF]/[0.06] px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="font-semibold">
                    🕒 Terakhir diperbarui: <strong className="font-extrabold">{formatWib(activeValidity.updatedAt)}</strong>
                  </span>
                  <span className="font-semibold">
                    📅 Berlaku sampai:{" "}
                    <strong className="rounded-lg bg-emerald-500/15 px-2 py-0.5 font-extrabold text-emerald-700 dark:text-emerald-300">
                      {formatWib(activeValidity.validUntil)}
                    </strong>
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  <strong className="text-foreground">{activeValidity.durationLabel}</strong> · {activeValidity.invalidationNote}
                </p>
              </div>
            )}

            {/* USDT / Risk Sizing Calculator */}
            <div className="ios-glass-subtle flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-extrabold">🧮 Kalkulator Ukuran Posisi Kripto (USDT &amp; IDR)</p>
                  <div className="inline-flex rounded-full bg-black/5 p-0.5 dark:bg-white/10">
                    <button
                      type="button"
                      onClick={() => setSizingMode("budget")}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold transition ${
                        sizingMode === "budget" ? "bg-white text-zinc-900 shadow-xs dark:bg-white/20 dark:text-white" : "text-zinc-500"
                      }`}
                    >
                      💰 Mode Modal ($)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSizingMode("risk")}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold transition ${
                        sizingMode === "risk" ? "bg-white text-zinc-900 shadow-xs dark:bg-white/20 dark:text-white" : "text-zinc-500"
                      }`}
                    >
                      🛡️ Mode Batas Rugi ($)
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {sizingMode === "budget"
                    ? "Atur modal per koin dalam USDT untuk melihat jumlah koin, estimasi profit TP2, dan risiko SL."
                    : "Atur batas rugi maksimal ($) jika kena Stop Loss — ukuran koin otomatis disesuaikan agar aman."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(sizingMode === "budget" ? USD_BUDGET_PRESETS : USD_RISK_PRESETS).map((preset) => {
                  const activeVal = sizingMode === "budget" ? budgetUsd : maxRiskUsd;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => (sizingMode === "budget" ? setBudgetUsd(preset.value) : setMaxRiskUsd(preset.value))}
                      className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
                        activeVal === preset.value ? "crystal-primary" : "ios-glass-pill text-zinc-600 dark:text-zinc-300"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                <label className="flex items-center gap-1 rounded-xl border border-zinc-200/80 bg-white/80 px-2.5 py-1 text-xs font-bold dark:border-white/15 dark:bg-zinc-900/70">
                  <span className="text-zinc-400">$</span>
                  <input
                    type="number"
                    min={5}
                    step={sizingMode === "budget" ? 50 : 5}
                    value={sizingMode === "budget" ? budgetUsd : maxRiskUsd}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n >= 0) {
                        if (sizingMode === "budget") setBudgetUsd(n);
                        else setMaxRiskUsd(n);
                      }
                    }}
                    aria-label="Nilai USDT"
                    className="w-20 bg-transparent text-right font-bold tabular-nums outline-none"
                  />
                </label>
              </div>
            </div>

            {/* Cards Grid */}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {activeList.map((coin, idx) => {
                const pos = calculateCryptoPosition({
                  amountUsd: sizingMode === "budget" ? budgetUsd : maxRiskUsd,
                  sizingMode,
                  entryUsd: coin.plan.entryHighUsd,
                  tp2Usd: coin.plan.tp2Usd,
                  slUsd: coin.plan.slUsd,
                });

                return (
                  <article
                    key={coin.symbol}
                    className="ios-glass-subtle flex flex-col justify-between gap-3 rounded-2xl border border-zinc-200/70 p-4 dark:border-white/10"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/crypto/${coin.symbol}`} className="flex min-w-0 items-center gap-2.5 group">
                          <CoinIcon symbol={coin.symbol} name={coin.name} size={32} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-black text-zinc-400">#{idx + 1}</span>
                              <span className="text-sm font-black group-hover:text-[#9A83FF]">{coin.symbol}</span>
                              <span className="rounded-full bg-black/5 px-1.5 py-0.5 text-[9px] font-bold dark:bg-white/10">
                                {coin.category}
                              </span>
                            </div>
                            <p className="truncate text-[11px] text-zinc-500">
                              {coin.name} · Vol {formatVolUsd(coin.volume24hUsd)}
                            </p>
                          </div>
                        </Link>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-black tabular-nums">{formatUsd(coin.priceUsd)}</p>
                          {coin.change24h != null && (
                            <p
                              className={`text-[11px] font-bold tabular-nums ${
                                coin.change24h >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {pct(coin.change24h)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Price Plan */}
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-white/75 p-2.5 text-center dark:bg-black/30">
                        <div>
                          <p className="text-[10px] font-bold text-zinc-500">Area Entry</p>
                          <p className="text-[11px] font-black tabular-nums">{formatUsd(coin.plan.entryLowUsd)}</p>
                          <p className="text-[9px] text-zinc-400 tabular-nums">s/d {formatUsd(coin.plan.entryHighUsd)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            TP2 (+{num(coin.plan.tp2Pct, 1)}%)
                          </p>
                          <p className="text-[11px] font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                            {formatUsd(coin.plan.tp2Usd)}
                          </p>
                          <p className="text-[9px] text-zinc-400 tabular-nums">TP1 {formatUsd(coin.plan.tp1Usd)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                            SL ({num(coin.plan.slPct, 1)}%)
                          </p>
                          <p className="text-[11px] font-black tabular-nums text-rose-700 dark:text-rose-300">
                            {formatUsd(coin.plan.slUsd)}
                          </p>
                          <p className="text-[9px] text-zinc-400">R:R {coin.plan.riskRewardRatio}</p>
                        </div>
                      </div>

                      {/* Position Sizing Outcome */}
                      <div className="flex flex-wrap items-center justify-between gap-1 rounded-xl border border-zinc-200/60 px-2.5 py-1.5 text-[11px] dark:border-white/10">
                        <span className="font-bold tabular-nums">
                          {formatQty(pos.quantity)} {coin.symbol} (${pos.usedUsd})
                        </span>
                        <span className="tabular-nums">
                          <strong className="text-emerald-600 dark:text-emerald-400">+${pos.estProfitTp2Usd}</strong>
                          <span className="mx-1 text-zinc-400">/</span>
                          <strong className="text-rose-600 dark:text-rose-400">-${pos.estLossSlUsd}</strong>
                        </span>
                      </div>

                      <ul className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                        {coin.reasons.map((r) => (
                          <li key={r} className="flex items-start gap-1.5">
                            <span className="text-[#9A83FF]">•</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <Link
                        href={`/crypto/${coin.symbol}`}
                        className="crystal-primary rounded-xl px-2 py-2 text-center text-[11px] font-bold"
                      >
                        📈 Chart Live
                      </Link>
                      <Link
                        href={`/crypto/bandingkan?k=${coin.symbol}`}
                        className="ios-glass-pill rounded-xl px-2 py-2 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
                      >
                        ⚖️ Banding
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          openAiCrypto(
                            coin.symbol,
                            `Kandidat ${activeTabMeta.label} (${formatUsd(coin.priceUsd)}, 24h ${coin.change24h != null ? pct(coin.change24h) : "-"}), Area Entry ${formatUsd(coin.plan.entryLowUsd)}-${formatUsd(coin.plan.entryHighUsd)}, TP2 ${formatUsd(coin.plan.tp2Usd)}, SL ${formatUsd(coin.plan.slUsd)}`
                          )
                        }
                        className="ios-glass-pill rounded-xl px-2 py-2 text-center text-[11px] font-bold hover:bg-white dark:hover:bg-white/10"
                      >
                        🤖 Tanya AI
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </Card>
        </>
      )}
    </main>
  );
}
