"use client";

import { useMemo, useState } from "react";
import { num, rp } from "@/lib/format";
import {
  calculateAverageDown,
  computePersonalTradeStats,
  evaluatePortfolioHealth,
  type PortfolioHoldingInput,
  type TradeStatInput,
} from "@/lib/portfolioAnalytics";
import { Card } from "./ui";

type QuickHoldingOption = {
  kode: string;
  harga_beli: number;
  lot: number;
  harga_pasar: number | null;
};

export function PortfolioCoachPanel({
  holdings,
  quickOptions,
  transactions,
  isCrypto = false,
}: {
  holdings: PortfolioHoldingInput[];
  quickOptions: QuickHoldingOption[];
  transactions: TradeStatInput[];
  isCrypto?: boolean;
}) {
  const lotSize = isCrypto ? 1 : 100;
  const unitLabel = isCrypto ? "Koin" : "Lot";

  const health = useMemo(() => evaluatePortfolioHealth(holdings), [holdings]);
  const stats = useMemo(
    () => computePersonalTradeStats(transactions, lotSize),
    [transactions, lotSize]
  );

  // Average Down / Scaling-In Calculator State
  const [selectedKode, setSelectedKode] = useState<string>("");
  const [curAvg, setCurAvg] = useState<string>("3000");
  const [curLot, setCurLot] = useState<string>("10");
  const [addPrice, setAddPrice] = useState<string>("2600");
  const [addLot, setAddLot] = useState<string>("10");

  const applyFromHolding = (kode: string) => {
    setSelectedKode(kode);
    const found = quickOptions.find((o) => o.kode === kode);
    if (!found) return;
    setCurAvg(String(Math.round(found.harga_beli)));
    setCurLot(String(found.lot));
    if (found.harga_pasar && found.harga_pasar > 0) {
      setAddPrice(String(Math.round(found.harga_pasar)));
    }
    setAddLot(String(Math.max(1, Math.round(found.lot))));
  };

  const avgDown = useMemo(
    () =>
      calculateAverageDown({
        currentAvgPrice: Number(curAvg),
        currentLots: Number(curLot),
        addPrice: Number(addPrice),
        addLots: Number(addLot),
        lotSize,
      }),
    [curAvg, curLot, addPrice, addLot, lotSize]
  );

  const healthBadgeCls =
    health.grade === "Sehat"
      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
      : health.grade === "Cukup"
      ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
      : "bg-rose-500/15 text-rose-700 dark:text-rose-300";

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* LEFT: Kesehatan Portofolio + Estimasi Dividen + Win-Rate Pribadi */}
      <Card className="space-y-4 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold tracking-tight">
              🩺 Kesehatan Portofolio &amp; Statistik Win-Rate
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Audit konsentrasi risiko, proyeksi dividen tahunan, dan evaluasi performa realisasi Anda.
            </p>
          </div>
          {health.holdingCount > 0 && (
            <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${healthBadgeCls}`}>
              Skor {health.score}/100 · {health.grade}
            </span>
          )}
        </div>

        {/* Health + Dividend + Win-Rate KPI Grid */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="ios-glass-subtle rounded-2xl p-3">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Bobot Terbesar</p>
            <p className="mt-1 text-base font-black tabular-nums">
              {health.maxStock ? `${health.maxStock.kode} ${health.maxStock.weightPct}%` : "—"}
            </p>
            <p className="text-[10px] text-zinc-500">
              {health.holdingCount} aset · {health.sectorCount} sektor
            </p>
          </div>

          {!isCrypto ? (
            <div className="ios-glass-subtle rounded-2xl p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                Est. Dividen / Thn
              </p>
              <p className="mt-1 text-base font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                {health.estimatedAnnualDividend > 0 ? rp(health.estimatedAnnualDividend) : "Rp 0"}
              </p>
              <p className="text-[10px] text-zinc-500">
                {health.portfolioYieldPct != null
                  ? `Yield ${health.portfolioYieldPct}% (~${rp(health.estimatedMonthlyDividend)}/bln)`
                  : "Belum ada dividen tercatat"}
              </p>
            </div>
          ) : (
            <div className="ios-glass-subtle rounded-2xl p-3">
              <p className="text-[10px] font-bold uppercase text-zinc-500">Sektor Dominan</p>
              <p className="mt-1 truncate text-sm font-black">
                {health.maxSector ? `${health.maxSector.sektor} (${health.maxSector.weightPct}%)` : "—"}
              </p>
              <p className="text-[10px] text-zinc-500">Alokasi kategori</p>
            </div>
          )}

          <div className="ios-glass-subtle rounded-2xl p-3">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Win-Rate Pribadi</p>
            <p className="mt-1 text-base font-black tabular-nums">
              {stats.winRatePct != null ? `${num(stats.winRatePct, 1)}%` : "—"}
            </p>
            <p className="text-[10px] text-zinc-500">
              {stats.closedCount > 0 ? `${stats.winCount} menang · ${stats.lossCount} rugi` : "Belum ada penjualan"}
            </p>
          </div>

          <div className="ios-glass-subtle rounded-2xl p-3">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Profit Factor</p>
            <p className="mt-1 text-base font-black tabular-nums">
              {stats.profitFactor != null ? (stats.profitFactor >= 99 ? "∞" : `${stats.profitFactor}x`) : "—"}
            </p>
            <p className="text-[10px] text-zinc-500">
              {stats.bestTicker ? `Top: ${stats.bestTicker.kode}` : "Target sehat ≥ 1.5x"}
            </p>
          </div>
        </div>

        {/* Health Warnings & Coach Tip */}
        <div className="space-y-2">
          {health.warnings.map((w) => (
            <p
              key={w}
              className="rounded-xl border border-zinc-200/70 bg-white/60 px-3 py-2 text-xs text-zinc-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300"
            >
              • {w}
            </p>
          ))}
          <p className="rounded-xl border border-[#9A83FF]/25 bg-[#9A83FF]/[0.06] px-3 py-2 text-xs font-semibold text-[#6F54F5] dark:text-[#C4B5FD]">
            💡 Evaluasi Trading: {stats.coachTip}
          </p>
        </div>
      </Card>

      {/* RIGHT: Kalkulator Average Down & BEP (Anti-Nyangkut) */}
      <Card className="space-y-3.5 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold tracking-tight">
              🧮 Kalkulator Average Down &amp; BEP
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Simulasikan cicil beli tahap berikutnya sebelum mengeksekusi order.
            </p>
          </div>
        </div>

        {quickOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-zinc-500">Isi dari posisi:</span>
            {quickOptions.slice(0, 6).map((opt) => (
              <button
                key={opt.kode}
                type="button"
                onClick={() => applyFromHolding(opt.kode)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                  selectedKode === opt.kode
                    ? "crystal-active"
                    : "ios-glass-pill text-zinc-600 hover:text-foreground dark:text-zinc-300"
                }`}
              >
                {opt.kode}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <label className="text-[11px] font-bold text-zinc-500">
            Harga Rata-rata Saat Ini
            <input
              type="number"
              min={1}
              value={curAvg}
              onChange={(e) => setCurAvg(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <label className="text-[11px] font-bold text-zinc-500">
            Jumlah {unitLabel} Saat Ini
            <input
              type="number"
              min={0.0001}
              step={isCrypto ? "any" : "1"}
              value={curLot}
              onChange={(e) => setCurLot(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <label className="text-[11px] font-bold text-zinc-500">
            Harga Beli Tambahan
            <input
              type="number"
              min={1}
              value={addPrice}
              onChange={(e) => setAddPrice(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <label className="text-[11px] font-bold text-zinc-500">
            Tambah Jumlah {unitLabel}
            <input
              type="number"
              min={0.0001}
              step={isCrypto ? "any" : "1"}
              value={addLot}
              onChange={(e) => setAddLot(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold tabular-nums dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
        </div>

        {avgDown.valid ? (
          <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-600 dark:text-zinc-400">Harga Rata-rata Baru</span>
              <span className="text-base font-black tabular-nums text-foreground">
                {rp(avgDown.newAvgPrice)}{" "}
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  ({avgDown.avgPriceChangePct > 0 ? "+" : ""}
                  {avgDown.avgPriceChangePct}%)
                </span>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-zinc-200/60 pt-2 text-[11px] dark:border-white/10">
              <div>
                <p className="text-zinc-500">Dana Tambahan</p>
                <p className="font-extrabold tabular-nums">{rp(avgDown.addCost)}</p>
              </div>
              <div>
                <p className="text-zinc-500">Total Modal ({num(avgDown.totalLots, isCrypto ? 4 : 0)} {unitLabel})</p>
                <p className="font-extrabold tabular-nums">{rp(avgDown.totalCost)}</p>
              </div>
            </div>
            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              🎯 Butuh naik <strong>+{avgDown.bepGainNeededPct}%</strong> dari {rp(Number(addPrice))} untuk balik modal (BEP).
            </p>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">Masukkan angka harga dan jumlah yang valid di atas.</p>
        )}
      </Card>
    </div>
  );
}
