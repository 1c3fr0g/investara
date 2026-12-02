export type AverageDownResult = {
  valid: boolean;
  totalLots: number;
  currentCost: number;
  addCost: number;
  totalCost: number;
  newAvgPrice: number;
  avgPriceChangePct: number;
  bepGainNeededPct: number;
};

/**
 * Computes new average buy price and Break-Even Point (BEP) % needed after averaging down / scaling in.
 */
export function calculateAverageDown(params: {
  currentAvgPrice: number;
  currentLots: number;
  addPrice: number;
  addLots: number;
  lotSize?: number;
}): AverageDownResult {
  const { currentAvgPrice, currentLots, addPrice, addLots, lotSize = 100 } = params;
  if (
    !Number.isFinite(currentAvgPrice) ||
    !Number.isFinite(currentLots) ||
    !Number.isFinite(addPrice) ||
    !Number.isFinite(addLots) ||
    currentAvgPrice <= 0 ||
    currentLots <= 0 ||
    addPrice <= 0 ||
    addLots <= 0
  ) {
    return {
      valid: false,
      totalLots: 0,
      currentCost: 0,
      addCost: 0,
      totalCost: 0,
      newAvgPrice: 0,
      avgPriceChangePct: 0,
      bepGainNeededPct: 0,
    };
  }

  const currentCost = currentAvgPrice * currentLots * lotSize;
  const addCost = addPrice * addLots * lotSize;
  const totalLots = currentLots + addLots;
  const totalCost = currentCost + addCost;
  const newAvgPrice = totalCost / (totalLots * lotSize);
  const avgPriceChangePct = ((newAvgPrice / currentAvgPrice) - 1) * 100;
  const bepGainNeededPct = Math.max(0, ((newAvgPrice / addPrice) - 1) * 100);

  return {
    valid: true,
    totalLots,
    currentCost,
    addCost,
    totalCost,
    newAvgPrice: Number(newAvgPrice.toFixed(2)),
    avgPriceChangePct: Number(avgPriceChangePct.toFixed(2)),
    bepGainNeededPct: Number(bepGainNeededPct.toFixed(2)),
  };
}

export type PortfolioHoldingInput = {
  kode: string;
  sektor?: string | null;
  nilai: number;
  modal: number;
  divTahun?: number | null;
};

export type PortfolioHealthReport = {
  score: number;
  grade: "Sehat" | "Cukup" | "Terkonsentrasi";
  totalValue: number;
  totalModal: number;
  holdingCount: number;
  sectorCount: number;
  maxStock: { kode: string; weightPct: number } | null;
  maxSector: { sektor: string; weightPct: number } | null;
  estimatedAnnualDividend: number;
  estimatedMonthlyDividend: number;
  portfolioYieldPct: number | null;
  warnings: string[];
};

export function evaluatePortfolioHealth(holdings: PortfolioHoldingInput[]): PortfolioHealthReport {
  const valid = holdings.filter((h) => Number.isFinite(h.nilai) && h.nilai > 0);
  const totalValue = valid.reduce((acc, h) => acc + h.nilai, 0);
  const totalModal = valid.reduce((acc, h) => acc + Math.max(0, h.modal), 0);
  const estimatedAnnualDividend = valid.reduce((acc, h) => acc + Math.max(0, h.divTahun ?? 0), 0);

  if (!valid.length || totalValue <= 0) {
    return {
      score: 0,
      grade: "Cukup",
      totalValue: 0,
      totalModal: 0,
      holdingCount: 0,
      sectorCount: 0,
      maxStock: null,
      maxSector: null,
      estimatedAnnualDividend: 0,
      estimatedMonthlyDividend: 0,
      portfolioYieldPct: null,
      warnings: ["Tambahkan posisi portofolio untuk melihat skor kesehatan dan konsentrasi risiko."],
    };
  }

  const byStock = new Map<string, number>();
  const bySector = new Map<string, number>();
  for (const h of valid) {
    byStock.set(h.kode, (byStock.get(h.kode) ?? 0) + h.nilai);
    const sec = (h.sektor ?? "Lainnya").trim() || "Lainnya";
    bySector.set(sec, (bySector.get(sec) ?? 0) + h.nilai);
  }

  let maxStock: { kode: string; weightPct: number } | null = null;
  for (const [kode, val] of byStock.entries()) {
    const weightPct = Number(((val / totalValue) * 100).toFixed(1));
    if (!maxStock || weightPct > maxStock.weightPct) maxStock = { kode, weightPct };
  }

  let maxSector: { sektor: string; weightPct: number } | null = null;
  for (const [sektor, val] of bySector.entries()) {
    const weightPct = Number(((val / totalValue) * 100).toFixed(1));
    if (!maxSector || weightPct > maxSector.weightPct) maxSector = { sektor, weightPct };
  }

  const warnings: string[] = [];
  let score = 90;

  if (byStock.size === 1) {
    score -= 35;
    warnings.push(`Seluruh modal (100%) terpusat di ${maxStock?.kode}. Pertimbangkan diversifikasi ke 3–6 emiten.`);
  } else if (maxStock && maxStock.weightPct > 45) {
    score -= 25;
    warnings.push(`Konsentrasi tinggi: ${maxStock.kode} mengambil ${maxStock.weightPct}% dari total nilai portofolio.`);
  } else if (maxStock && maxStock.weightPct > 35) {
    score -= 12;
    warnings.push(`Bobot ${maxStock.kode} cukup besar (${maxStock.weightPct}%). Jaga agar tidak melebihi 35% per aset.`);
  }

  if (bySector.size >= 1 && maxSector && maxSector.weightPct > 55 && byStock.size > 1) {
    score -= 18;
    warnings.push(`Sektor ${maxSector.sektor} mendominasi ${maxSector.weightPct}% portofolio — rentan terhadap rotasi sektor.`);
  } else if (bySector.size >= 1 && maxSector && maxSector.weightPct > 45 && byStock.size > 1) {
    score -= 8;
    warnings.push(`Sektor ${maxSector.sektor} mencapai ${maxSector.weightPct}% dari total alokasi.`);
  }

  if (byStock.size >= 4 && bySector.size >= 3) score += 8;
  score = Math.max(15, Math.min(100, Math.round(score)));

  if (!warnings.length) {
    warnings.push("Diversifikasi aset & sektor Anda sudah seimbang dan terkendali.");
  }

  const grade: PortfolioHealthReport["grade"] =
    score >= 75 ? "Sehat" : score >= 50 ? "Cukup" : "Terkonsentrasi";

  const portfolioYieldPct =
    totalValue > 0 && estimatedAnnualDividend > 0
      ? Number(((estimatedAnnualDividend / totalValue) * 100).toFixed(2))
      : null;

  return {
    score,
    grade,
    totalValue,
    totalModal,
    holdingCount: byStock.size,
    sectorCount: bySector.size,
    maxStock,
    maxSector,
    estimatedAnnualDividend: Math.round(estimatedAnnualDividend),
    estimatedMonthlyDividend: Math.round(estimatedAnnualDividend / 12),
    portfolioYieldPct,
    warnings,
  };
}

export type TradeStatInput = {
  kode: string;
  tipe: "BELI" | "JUAL";
  harga: number;
  lot: number;
  fee: number;
  tanggal: string;
  created_at: number;
};

export type PersonalTradeStats = {
  closedCount: number;
  winCount: number;
  lossCount: number;
  winRatePct: number | null;
  totalRealizedPnl: number;
  avgWinRp: number | null;
  avgLossRp: number | null;
  profitFactor: number | null;
  bestTicker: { kode: string; pnlRp: number } | null;
  worstTicker: { kode: string; pnlRp: number } | null;
  coachTip: string;
};

/**
 * Replays FIFO across portfolio buy/sell transactions to measure personal Win-Rate, Profit Factor, and coaching tip.
 */
export function computePersonalTradeStats(
  transactions: TradeStatInput[],
  lotSize = 100
): PersonalTradeStats {
  const sorted = [...transactions].sort(
    (a, b) => a.tanggal.localeCompare(b.tanggal) || a.created_at - b.created_at
  );
  const queues = new Map<string, Array<{ lot: number; unitCost: number }>>();
  const tickerPnl = new Map<string, number>();

  let closedCount = 0;
  let winCount = 0;
  let lossCount = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let totalRealizedPnl = 0;

  for (const tx of sorted) {
    const qty = tx.lot;
    if (!(qty > 0) || !(tx.harga > 0)) continue;

    if (tx.tipe === "BELI") {
      const unitCost = tx.harga + (tx.fee || 0) / (qty * lotSize);
      const q = queues.get(tx.kode) ?? [];
      q.push({ lot: qty, unitCost });
      queues.set(tx.kode, q);
    } else if (tx.tipe === "JUAL") {
      const q = queues.get(tx.kode);
      if (!q || !q.length) continue;
      let remaining = qty;
      let costBasis = 0;
      let matchedLot = 0;

      while (remaining > 1e-9 && q.length > 0) {
        const head = q[0];
        const take = Math.min(remaining, head.lot);
        costBasis += take * lotSize * head.unitCost;
        matchedLot += take;
        head.lot -= take;
        remaining -= take;
        if (head.lot <= 1e-9) q.shift();
      }

      if (matchedLot > 0) {
        const proceeds = matchedLot * lotSize * tx.harga - (tx.fee || 0) * (matchedLot / qty);
        const pnl = proceeds - costBasis;
        closedCount++;
        totalRealizedPnl += pnl;
        tickerPnl.set(tx.kode, (tickerPnl.get(tx.kode) ?? 0) + pnl);
        if (pnl >= 0) {
          winCount++;
          grossProfit += pnl;
        } else {
          lossCount++;
          grossLoss += Math.abs(pnl);
        }
      }
    }
  }

  let bestTicker: { kode: string; pnlRp: number } | null = null;
  let worstTicker: { kode: string; pnlRp: number } | null = null;
  for (const [kode, pnl] of tickerPnl.entries()) {
    const rounded = Math.round(pnl);
    if (!bestTicker || rounded > bestTicker.pnlRp) bestTicker = { kode, pnlRp: rounded };
    if (!worstTicker || rounded < worstTicker.pnlRp) worstTicker = { kode, pnlRp: rounded };
  }

  const winRatePct = closedCount > 0 ? Number(((winCount / closedCount) * 100).toFixed(1)) : null;
  const avgWinRp = winCount > 0 ? Math.round(grossProfit / winCount) : null;
  const avgLossRp = lossCount > 0 ? Math.round(grossLoss / lossCount) : null;
  const profitFactor =
    grossLoss > 0
      ? Number((grossProfit / grossLoss).toFixed(2))
      : grossProfit > 0
      ? 99
      : null;

  let coachTip = "Catat transaksi BELI dan JUAL agar sistem dapat mengukur Win-Rate dan Profit Factor pribadi Anda.";
  if (closedCount > 0) {
    if (avgWinRp != null && avgLossRp != null && avgLossRp > avgWinRp * 1.2) {
      coachTip =
        "Rata-rata kerugian lebih besar dari rata-rata profit — perketat disiplin Stop Loss dan gunakan Mode Batas Rugi Maks di Kompas Saham.";
    } else if (profitFactor != null && profitFactor >= 1.5 && (winRatePct ?? 0) >= 50) {
      coachTip = "Eksekusi sangat disiplin! Profit Factor sehat dan rata-rata cuan terjaga di atas rata-rata rugi.";
    } else if ((winRatePct ?? 0) < 45) {
      coachTip =
        "Win-Rate masih di bawah 45% — pastikan entry menunggu area support dan cek Konfluensi 4 Pilar sebelum membeli.";
    } else {
      coachTip = "Performa cukup stabil. Pertahankan konsistensi ukuran lot dan biarkan pemenang berjalan sampai TP2.";
    }
  }

  return {
    closedCount,
    winCount,
    lossCount,
    winRatePct,
    totalRealizedPnl: Math.round(totalRealizedPnl),
    avgWinRp,
    avgLossRp,
    profitFactor,
    bestTicker,
    worstTicker,
    coachTip,
  };
}
