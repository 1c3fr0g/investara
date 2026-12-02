import { computeBestBuy, getTickSize, roundToTick } from "./bestBuy";
import type { KompasSignalInput, KompasTrackRecordSummary } from "./db";
import { num } from "./format";
import { rankInvestments, type InvestmentCandidate } from "./investmentRanking";
import type { MacroRegimeSummary } from "./macroRegime";
import { screenStocks } from "./screener";
import type { BestBuyData, ListItem } from "./types";

export type ActionHubMode = "swing" | "fundamental" | "dividen" | "valuasi";
export type PositionSizingMode = "budget" | "risk";

export type ConfluenceStatus = "good" | "warn" | "bad" | "neutral";

export type ConfluencePillar = {
  key: "fundamental" | "momentum" | "flow" | "news";
  label: string;
  status: ConfluenceStatus;
  note: string;
};

export type ConfluenceSummary = {
  alignedCount: number;
  totalCount: number;
  tone: "good" | "warn" | "bad";
  verdict: string;
  pillars: ConfluencePillar[];
};

export type ActionHubStrategyAdvice = {
  regime: MacroRegimeSummary["regime"];
  headline: string;
  actionTip: string;
  preferredMode: ActionHubMode;
  maxRiskPerTradePct: number;
};

export type ActionHubSwingItem = {
  kode: string;
  nama: string;
  sektor: string | null;
  harga: number;
  perubahan_pct: number | null;
  nilai: number | null;
  swing_prob: number | null;
  swing_tier: "SUPER" | "HIGH_CONVICTION" | null;
  foreign_flow: number | null;
  foreign_status: ListItem["foreign_status"];
  cmf: number | null;
  plan: BestBuyData;
  confluence: ConfluenceSummary;
  reasons: string[];
};

export type InvestmentPricePlan = {
  entryLow: number;
  entryHigh: number;
  tp1Price: number;
  tp1Pct: number;
  tp2Price: number;
  tp2Pct: number;
  slPrice: number;
  slPct: number;
  riskRewardRatio: string;
  basis: string;
};

export type ActionHubInvestItem = {
  kode: string;
  nama: string;
  sektor: string | null;
  harga: number | null;
  nilai: number | null;
  score: number;
  coverage: number;
  per: number | null;
  pbv: number | null;
  roe: number | null;
  yield_pct: number | null;
  laba_growth: number | null;
  ex_akan: number | null;
  plan: InvestmentPricePlan | null;
  confluence: ConfluenceSummary;
  flags: string[];
  reasons: string[];
};

export type ActionHubFlowItem = {
  kode: string;
  nama: string;
  sektor: string | null;
  harga: number | null;
  perubahan_pct: number | null;
  nilai: number | null;
  foreign_flow: number | null;
  foreign_status: ListItem["foreign_status"];
  cmf: number | null;
};

export type ActionHubNewsItem = {
  kode: string;
  nama: string;
  direction: "TAKE" | "AVOID" | "WATCH";
  reason: string;
  harga: number | null;
  perubahan_pct: number | null;
  headline: string;
  publisher: string;
  url: string;
  publishedAt: number;
};

export type ActionHubSectorItem = {
  nama: string;
  jumlah: number;
  perubahan_pct: number;
  naik: number;
  turun: number;
};

export type ActionHubIhsg = {
  harga: number | null;
  perubahan: number | null;
  perubahan_pct: number | null;
  waktu: number | null;
};

export type RecommendationValidity = {
  updatedAt: number;
  validUntil: number;
  durationLabel: string;
  invalidationNote: string;
};

export type ActionHubResponse = {
  updatedAt: number;
  universeCount: number;
  ihsg: ActionHubIhsg;
  macro: MacroRegimeSummary;
  advice: ActionHubStrategyAdvice;
  validity: Record<ActionHubMode, RecommendationValidity>;
  topSectors: ActionHubSectorItem[];
  weakSectors: ActionHubSectorItem[];
  swing: ActionHubSwingItem[];
  fundamental: ActionHubInvestItem[];
  dividen: ActionHubInvestItem[];
  valuasi: ActionHubInvestItem[];
  accumulation: ActionHubFlowItem[];
  catalysts: ActionHubNewsItem[];
  risks: ActionHubNewsItem[];
  trackRecord?: KompasTrackRecordSummary | null;
};

export type PositionPlan = {
  lots: number;
  shares: number;
  usedCapital: number;
  estProfitTp1: number;
  estProfitTp2: number;
  estLossSl: number;
};

/**
 * Compute concrete IDX lot sizing (1 lot = 100 shares) and Rupiah P/L estimates from a user's budget.
 */
export function calculatePositionPlan(
  budgetIdr: number,
  entryPrice: number,
  tp1Price: number,
  tp2Price: number,
  slPrice: number
): PositionPlan {
  if (!Number.isFinite(budgetIdr) || budgetIdr <= 0 || !Number.isFinite(entryPrice) || entryPrice <= 0) {
    return { lots: 0, shares: 0, usedCapital: 0, estProfitTp1: 0, estProfitTp2: 0, estLossSl: 0 };
  }
  const costPerLot = entryPrice * 100;
  const lots = Math.floor(budgetIdr / costPerLot);
  const shares = lots * 100;
  const usedCapital = shares * entryPrice;
  const estProfitTp1 = Math.max(0, Math.round((tp1Price - entryPrice) * shares));
  const estProfitTp2 = Math.max(0, Math.round((tp2Price - entryPrice) * shares));
  const estLossSl = Math.max(0, Math.round((entryPrice - slPrice) * shares));
  return { lots, shares, usedCapital, estProfitTp1, estProfitTp2, estLossSl };
}

/**
 * Risk-based position sizing: compute safe IDX lots so hitting Stop Loss never exceeds maxLossIdr.
 */
export function calculateRiskBasedPositionPlan(
  maxLossIdr: number,
  entryPrice: number,
  tp1Price: number,
  tp2Price: number,
  slPrice: number
): PositionPlan {
  if (
    !Number.isFinite(maxLossIdr) ||
    maxLossIdr <= 0 ||
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(slPrice) ||
    slPrice >= entryPrice
  ) {
    return { lots: 0, shares: 0, usedCapital: 0, estProfitTp1: 0, estProfitTp2: 0, estLossSl: 0 };
  }
  const riskPerLot = (entryPrice - slPrice) * 100;
  if (riskPerLot <= 0) {
    return { lots: 0, shares: 0, usedCapital: 0, estProfitTp1: 0, estProfitTp2: 0, estLossSl: 0 };
  }
  const lots = Math.floor(maxLossIdr / riskPerLot);
  const shares = lots * 100;
  const usedCapital = shares * entryPrice;
  const estProfitTp1 = Math.max(0, Math.round((tp1Price - entryPrice) * shares));
  const estProfitTp2 = Math.max(0, Math.round((tp2Price - entryPrice) * shares));
  const estLossSl = Math.max(0, Math.round((entryPrice - slPrice) * shares));
  return { lots, shares, usedCapital, estProfitTp1, estProfitTp2, estLossSl };
}

/**
 * 4-Pillar Confluence evaluator: Fundamental × Momentum/Teknikal × Arus Dana × Berita.
 * Prevents conflicting signals (e.g. good fundamentals with active risk news or heavy distribution).
 */
export function evaluateConfluence(params: {
  roe?: number | null;
  per?: number | null;
  pbv?: number | null;
  investScore?: number | null;
  perubahanPct?: number | null;
  swingProb?: number | null;
  foreignFlow?: number | null;
  foreignStatus?: ListItem["foreign_status"];
  cmf?: number | null;
  newsDirection?: "TAKE" | "AVOID" | "WATCH" | null;
}): ConfluenceSummary {
  const {
    roe,
    per,
    pbv,
    investScore,
    perubahanPct,
    swingProb,
    foreignFlow,
    foreignStatus,
    cmf,
    newsDirection,
  } = params;

  // 1. Fundamental pillar
  let fundStatus: ConfluenceStatus = "neutral";
  let fundNote = "Data fundamental terbatas";
  if (investScore != null && investScore >= 65) {
    fundStatus = "good";
    fundNote = `Skor fundamental kuat (${Math.round(investScore)}/100)`;
  } else if ((roe != null && roe >= 10) && (per == null || (per > 0 && per <= 22))) {
    fundStatus = "good";
    fundNote = `ROE sehat (${roe.toFixed(1)}%)${per != null ? `, PER ${per.toFixed(1)}x` : ""}`;
  } else if ((roe != null && roe < 3) || (per != null && per < 0) || (pbv != null && pbv > 8)) {
    fundStatus = "bad";
    fundNote = "Profitabilitas lemah atau valuasi terlalu mahal";
  } else if (roe != null || per != null || investScore != null) {
    fundStatus = "warn";
    fundNote = "Fundamental cukup / moderat";
  }

  // 2. Momentum / Price Action pillar
  let momStatus: ConfluenceStatus = "neutral";
  let momNote = "Pergerakan harga netral";
  if (swingProb != null && swingProb >= 75 && (perubahanPct == null || (perubahanPct >= -1.5 && perubahanPct <= 3.5))) {
    momStatus = "good";
    momNote = `Momentum ideal (${Math.round(swingProb)}%)`;
  } else if (perubahanPct != null && perubahanPct >= -1.2 && perubahanPct <= 2.5) {
    momStatus = "good";
    momNote = `Harga stabil di area entry (${perubahanPct >= 0 ? "+" : ""}${perubahanPct.toFixed(1)}%)`;
  } else if (perubahanPct != null && perubahanPct > 4.5) {
    momStatus = "warn";
    momNote = `Sudah naik tinggi (+${perubahanPct.toFixed(1)}%), rawan pullback`;
  } else if (perubahanPct != null && perubahanPct < -3.0) {
    momStatus = "bad";
    momNote = `Tekanan jual kuat (${perubahanPct.toFixed(1)}%)`;
  } else if (perubahanPct != null) {
    momStatus = "warn";
    momNote = `Pergerakan moderat (${perubahanPct >= 0 ? "+" : ""}${perubahanPct.toFixed(1)}%)`;
  }

  // 3. Flow / Bandarmology pillar
  let flowStatus: ConfluenceStatus = "neutral";
  let flowNote = "Arus dana netral";
  if (
    foreignStatus === "Akumulasi Masif" ||
    foreignStatus === "Akumulasi" ||
    (foreignFlow != null && foreignFlow > 0) ||
    (cmf != null && cmf >= 0.05)
  ) {
    flowStatus = "good";
    flowNote =
      foreignStatus === "Akumulasi Masif" || foreignStatus === "Akumulasi"
        ? foreignStatus
        : cmf != null && cmf >= 0.05
        ? `Tekanan beli CMF +${cmf.toFixed(2)}`
        : "Arus dana asing positif";
  } else if (
    foreignStatus === "Distribusi Masif" ||
    foreignStatus === "Distribusi" ||
    (cmf != null && cmf <= -0.08)
  ) {
    flowStatus = "bad";
    flowNote = foreignStatus ?? `Tekanan distribusi CMF ${cmf?.toFixed(2) ?? ""}`;
  } else if (cmf != null) {
    flowStatus = "warn";
    flowNote = `Arus volume seimbang (CMF ${cmf.toFixed(2)})`;
  }

  // 4. News / Catalyst pillar
  let newsStatus: ConfluenceStatus = "good";
  let newsNote = "Tidak ada berita risiko negatif";
  if (newsDirection === "TAKE") {
    newsStatus = "good";
    newsNote = "Didukung berita katalis positif";
  } else if (newsDirection === "AVOID") {
    newsStatus = "bad";
    newsNote = "Terdeteksi berita risiko / sentimen negatif";
  } else if (newsDirection === "WATCH") {
    newsStatus = "warn";
    newsNote = "Ada berita pantauan sektoral/emiten";
  }

  const pillars: ConfluencePillar[] = [
    { key: "fundamental", label: "Fund", status: fundStatus, note: fundNote },
    { key: "momentum", label: "Tren", status: momStatus, note: momNote },
    { key: "flow", label: "Dana", status: flowStatus, note: flowNote },
    { key: "news", label: "Berita", status: newsStatus, note: newsNote },
  ];

  const alignedCount = pillars.filter((p) => p.status === "good").length;
  const hasBadNews = newsStatus === "bad";
  const badCount = pillars.filter((p) => p.status === "bad").length;

  let tone: "good" | "warn" | "bad" = "warn";
  let verdict = `Selektif (${alignedCount}/4 pilar selaras) — cek chart sebelum masuk`;

  if (hasBadNews) {
    tone = "bad";
    verdict = "Tunda — Ada Berita Risiko Negatif";
  } else if (badCount >= 2) {
    tone = "bad";
    verdict = `Waspada (${alignedCount}/4 pilar) — tunggu perbaikan tren/arus dana`;
  } else if (momStatus === "warn" && perubahanPct != null && perubahanPct > 4.5) {
    tone = "warn";
    verdict = `Tunggu Pullback (${alignedCount}/4 pilar) — jangan kejar pucuk`;
  } else if (alignedCount >= 4) {
    tone = "good";
    verdict = "Sangat Selaras (4/4 Pilar) — Siap Pantau Area Entry";
  } else if (alignedCount === 3) {
    tone = "good";
    verdict = "Peluang Kuat (3/4 Pilar) — Layak Cicil di Area Entry";
  }

  return {
    alignedCount,
    totalCount: 4,
    tone,
    verdict,
    pillars,
  };
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Shift a timestamp in Jakarta/WIB calendar days and snap to BEI closing time (16:00 WIB = 09:00 UTC),
 * skipping weekends (Saturday/Sunday) so validity always ends on a weekday trading session.
 */
function snapToIdxCloseWib(wibDateUtc: Date): number {
  const day = wibDateUtc.getUTCDay();
  if (day === 6) wibDateUtc.setUTCDate(wibDateUtc.getUTCDate() + 2); // Sat -> Mon
  else if (day === 0) wibDateUtc.setUTCDate(wibDateUtc.getUTCDate() + 1); // Sun -> Mon
  // 16:00 WIB == 09:00 UTC on the same WIB calendar date
  return Date.UTC(
    wibDateUtc.getUTCFullYear(),
    wibDateUtc.getUTCMonth(),
    wibDateUtc.getUTCDate(),
    9,
    0,
    0,
    0
  );
}

export function addIdxTradingDays(baseMs: number, tradingDays: number): number {
  const safeMs = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : Date.now();
  const wib = new Date(safeMs + WIB_OFFSET_MS);
  // If after 16:00 WIB on a weekday, count from next day; otherwise today is day 0
  let added = 0;
  while (added < Math.max(1, tradingDays)) {
    wib.setUTCDate(wib.getUTCDate() + 1);
    const dow = wib.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      added++;
    }
  }
  return snapToIdxCloseWib(wib);
}

export function addCalendarDaysToIdxClose(baseMs: number, calendarDays: number): number {
  const safeMs = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : Date.now();
  const wib = new Date(safeMs + WIB_OFFSET_MS + Math.max(1, calendarDays) * DAY_MS);
  return snapToIdxCloseWib(wib);
}

export function computeRecommendationValidity(
  updatedAt: number,
  mode: ActionHubMode
): RecommendationValidity {
  if (mode === "swing") {
    return {
      updatedAt,
      validUntil: addIdxTradingDays(updatedAt, 5),
      durationLabel: "5 hari bursa (s/d penutupan 16:00 WIB)",
      invalidationNote: "Batal lebih cepat jika harga menyentuh Target 2 (TP2) atau menembus Stop Loss (SL).",
    };
  }
  if (mode === "dividen") {
    return {
      updatedAt,
      validUntil: addCalendarDaysToIdxClose(updatedAt, 30),
      durationLabel: "30 hari kalender (atau H-1 Ex-Date)",
      invalidationNote: "Evaluasi ulang bila jadwal Cum/Ex-Date dividen berubah atau harga melewati Target 2.",
    };
  }
  if (mode === "valuasi") {
    return {
      updatedAt,
      validUntil: addCalendarDaysToIdxClose(updatedAt, 60),
      durationLabel: "60 hari kalender (evaluasi valuasi)",
      invalidationNote: "Evaluasi ulang jika PER/PBV sudah menyamai median sektor atau menyentuh batas risiko.",
    };
  }
  return {
    updatedAt,
    validUntil: addCalendarDaysToIdxClose(updatedAt, 90),
    durationLabel: "90 hari kalender (1 kuartal)",
    invalidationNote: "Evaluasi ulang setiap rilis laporan keuangan kuartalan terbaru atau jika menembus batas risiko.",
  };
}

export function buildStrategyAdvice(macro: MacroRegimeSummary): ActionHubStrategyAdvice {
  if (macro.regime === "RISK_ON") {
    return {
      regime: "RISK_ON",
      headline: "Pasar Kondusif — Peluang Swing & Akumulasi Terbuka",
      actionTip:
        "Sentimen makro mendukung arus dana masuk. Anda bisa aktif memantau kandidat Trading Cepat (Swing) dengan tetap disiplin Stop Loss, atau mencicil saham Fundamental unggulan.",
      preferredMode: "swing",
      maxRiskPerTradePct: 2,
    };
  }
  if (macro.regime === "RISK_OFF") {
    return {
      regime: "RISK_OFF",
      headline: "Pasar Waspada — Utamakan Proteksi Modal & Saham Defensif",
      actionTip:
        "Tekanan global sedang tinggi. Perkecil ukuran lot saat swing, jangan kejar harga hijau, atau fokus pada saham Dividen & Valuasi murah yang defensif.",
      preferredMode: "dividen",
      maxRiskPerTradePct: 1,
    };
  }
  return {
    regime: "NETRAL",
    headline: "Pasar Selektif — Fokus ke Saham Berarus Dana & Sektor Kuat",
    actionTip:
      "Pasar bergerak campuran. Pilih hanya saham yang likuid di sektor penguat hari ini, tunggu di area entry, dan hindari saham yang masuk Radar Risiko.",
    preferredMode: "fundamental",
    maxRiskPerTradePct: 1.5,
  };
}

export function computeInvestmentPricePlan(params: {
  harga: number | null;
  score: number;
  mode: "seimbang" | "dividen" | "valuasi";
  per?: number | null;
  sectorMedianPer?: number | null;
  pbv?: number | null;
  sectorMedianPbv?: number | null;
  yieldPct?: number | null;
}): InvestmentPricePlan | null {
  const { harga, score, mode, per, sectorMedianPer, pbv, sectorMedianPbv, yieldPct } = params;
  if (harga === null || !Number.isFinite(harga) || harga <= 50) return null;

  const tick = getTickSize(harga);
  const entryLow = Math.max(50, roundToTick(harga * 0.96, "floor"));
  const entryHigh = Math.max(entryLow + tick, roundToTick(harga, "round"));

  const bounds =
    mode === "valuasi"
      ? { min: 10, max: 25, base: 10 + (Math.max(0, Math.min(100, score)) / 100) * 12 }
      : mode === "dividen"
      ? { min: 6, max: 15, base: 6 + (Math.max(0, Math.min(100, score)) / 100) * 7 }
      : { min: 8, max: 20, base: 8 + (Math.max(0, Math.min(100, score)) / 100) * 10 };

  let targetUpsidePct = bounds.base;
  let basis =
    mode === "dividen"
      ? `Target moderat + estimasi dividen${yieldPct != null && yieldPct > 0 ? ` (~${yieldPct.toFixed(1)}%/thn)` : ""}`
      : "Proyeksi moderat berbasis skor fundamental sektor";

  const perUpside =
    per != null && sectorMedianPer != null && per > 0 && sectorMedianPer > per
      ? ((sectorMedianPer / per) - 1) * 100 * 0.65
      : null;
  const pbvUpside =
    pbv != null && sectorMedianPbv != null && pbv > 0 && sectorMedianPbv > pbv
      ? ((sectorMedianPbv / pbv) - 1) * 100 * 0.65
      : null;

  if (perUpside != null && Number.isFinite(perUpside) && perUpside >= bounds.min) {
    targetUpsidePct = perUpside;
    basis = "Konvergensi konservatif ke median PER sektor";
  } else if (pbvUpside != null && Number.isFinite(pbvUpside) && pbvUpside >= bounds.min) {
    targetUpsidePct = pbvUpside;
    basis = "Konvergensi konservatif ke median PBV sektor";
  }

  const clampedUpside = Math.max(bounds.min, Math.min(bounds.max, targetUpsidePct));
  const tp1Price = Math.max(entryHigh + tick, roundToTick(entryHigh * (1 + (clampedUpside * 0.5) / 100), "ceil"));
  const tp2Price = Math.max(tp1Price + tick, roundToTick(entryHigh * (1 + clampedUpside / 100), "ceil"));
  const slPrice = Math.max(50, Math.min(entryLow - tick, roundToTick(entryLow * 0.93, "floor")));

  const changeFromEntry = (price: number) => Number((((price / entryHigh) - 1) * 100).toFixed(1));
  const risk = Math.max(tick, entryHigh - slPrice);
  const reward = Math.max(tick, tp2Price - entryHigh);
  const riskRewardRatio = `1 : ${num(reward / risk, 2)}`;

  return {
    entryLow,
    entryHigh,
    tp1Price,
    tp1Pct: changeFromEntry(tp1Price),
    tp2Price,
    tp2Pct: changeFromEntry(tp2Price),
    slPrice,
    slPct: changeFromEntry(slPrice),
    riskRewardRatio,
    basis,
  };
}

function toInvestItem(
  candidate: InvestmentCandidate,
  sourceMap: Map<string, ListItem>,
  newsDirMap: Map<string, "TAKE" | "AVOID" | "WATCH">,
  mode: "seimbang" | "dividen" | "valuasi"
): ActionHubInvestItem {
  const raw = sourceMap.get(candidate.kode);
  const reasons: string[] = [];
  reasons.push(`Skor ${Math.round(candidate.score)}/100 dibanding rata-rata emiten di sektornya.`);
  if (raw?.roe != null && raw.roe >= 12) {
    reasons.push(`Profitabilitas kuat dengan ROE ${raw.roe.toFixed(1)}%.`);
  }
  if (mode === "dividen" && raw?.yield_pct != null && raw.yield_pct > 0) {
    reasons.push(`Yield dividen sekitar ${raw.yield_pct.toFixed(2)}%${raw.payout != null ? ` (payout ${raw.payout.toFixed(0)}%)` : ""}.`);
  } else if (mode === "valuasi" && raw?.per != null && raw.per > 0) {
    reasons.push(`Valuasi relatif murah (PER ${raw.per.toFixed(1)}x${raw.pbv != null ? `, PBV ${raw.pbv.toFixed(2)}x` : ""}).`);
  } else if (raw?.laba_growth != null && raw.laba_growth > 0) {
    reasons.push(`Pertumbuhan laba positif (+${raw.laba_growth.toFixed(1)}%).`);
  }

  const valueFactor = candidate.factors.find((f) => f.key === "value");
  const perMetric = valueFactor?.metrics.find((m) => m.key === "per");
  const pbvMetric = valueFactor?.metrics.find((m) => m.key === "pbv");

  const plan = computeInvestmentPricePlan({
    harga: candidate.harga,
    score: candidate.score,
    mode,
    per: raw?.per ?? null,
    sectorMedianPer: perMetric?.median ?? null,
    pbv: raw?.pbv ?? null,
    sectorMedianPbv: pbvMetric?.median ?? null,
    yieldPct: raw?.yield_pct ?? null,
  });

  const confluence = evaluateConfluence({
    roe: raw?.roe ?? null,
    per: raw?.per ?? null,
    pbv: raw?.pbv ?? null,
    investScore: candidate.score,
    perubahanPct: raw?.perubahan_pct ?? null,
    swingProb: raw?.swing_prob ?? null,
    foreignFlow: raw?.foreign_flow ?? null,
    foreignStatus: raw?.foreign_status ?? null,
    cmf: raw?.cmf ?? null,
    newsDirection: newsDirMap.get(candidate.kode) ?? null,
  });

  return {
    kode: candidate.kode,
    nama: candidate.nama,
    sektor: candidate.sektor,
    harga: candidate.harga,
    nilai: candidate.nilai,
    score: Math.round(candidate.score),
    coverage: Math.round(candidate.coverage),
    per: raw?.per ?? null,
    pbv: raw?.pbv ?? null,
    roe: raw?.roe ?? null,
    yield_pct: raw?.yield_pct ?? null,
    laba_growth: raw?.laba_growth ?? null,
    ex_akan: raw?.ex_akan ?? null,
    plan,
    confluence,
    flags: candidate.flags.slice(0, 2),
    reasons: reasons.slice(0, 3),
  };
}

function computeSectors(items: ListItem[]): { top: ActionHubSectorItem[]; weak: ActionHubSectorItem[] } {
  const map = new Map<string, { sum: number; count: number; total: number; naik: number; turun: number }>();
  for (const item of items) {
    if (!item.sektor) continue;
    const entry = map.get(item.sektor) ?? { sum: 0, count: 0, total: 0, naik: 0, turun: 0 };
    entry.total++;
    if (item.perubahan_pct != null && Number.isFinite(item.perubahan_pct)) {
      entry.sum += item.perubahan_pct;
      entry.count++;
      if (item.perubahan_pct > 0) entry.naik++;
      else if (item.perubahan_pct < 0) entry.turun++;
    }
    map.set(item.sektor, entry);
  }
  const sectors: ActionHubSectorItem[] = [];
  for (const [nama, stats] of map.entries()) {
    if (stats.count < 3) continue;
    sectors.push({
      nama,
      jumlah: stats.total,
      perubahan_pct: Number((stats.sum / stats.count).toFixed(2)),
      naik: stats.naik,
      turun: stats.turun,
    });
  }
  sectors.sort((a, b) => b.perubahan_pct - a.perubahan_pct);
  return {
    top: sectors.slice(0, 3),
    weak: sectors.length > 3 ? sectors.slice(-2).reverse() : [],
  };
}

export type RawNewsPickInput = {
  kode: string;
  nama: string;
  direction: "TAKE" | "AVOID" | "WATCH";
  reason: string;
  harga: number | null;
  perubahan_pct: number | null;
  article: { judul: string; penerbit: string; url: string; publishedAt: number };
};

export function buildActionHubSnapshot(params: {
  items: ListItem[];
  ihsg: ActionHubIhsg;
  macro: MacroRegimeSummary;
  newsPicks: RawNewsPickInput[];
  updatedAt: number;
}): ActionHubResponse {
  const { items, ihsg, macro, newsPicks, updatedAt } = params;
  const sourceMap = new Map(items.map((item) => [item.kode, item]));
  const newsDirMap = new Map<string, "TAKE" | "AVOID" | "WATCH">();
  for (const pick of newsPicks) {
    const prev = newsDirMap.get(pick.kode);
    // Prioritize AVOID over TAKE/WATCH so risk warnings are never masked
    if (prev === "AVOID") continue;
    if (pick.direction === "AVOID" || !prev) {
      newsDirMap.set(pick.kode, pick.direction);
    }
  }
  const advice = buildStrategyAdvice(macro);

  // 1. Top Swing candidates with tick-aligned Entry / TP / SL
  const swingRaw = screenStocks(items, new URLSearchParams("grup=swing")).sort((a, b) => {
    const tierA = a.swing_tier === "SUPER" ? 2 : 1;
    const tierB = b.swing_tier === "SUPER" ? 2 : 1;
    if (tierA !== tierB) return tierB - tierA;
    const probDiff = (b.swing_prob ?? 0) - (a.swing_prob ?? 0);
    if (probDiff !== 0) return probDiff;
    return (b.foreign_flow ?? 0) - (a.foreign_flow ?? 0);
  });

  const swing: ActionHubSwingItem[] = [];
  for (const item of swingRaw) {
    if (item.harga == null || item.harga <= 50) continue;
    const plan = computeBestBuy({ harga: item.harga, hari_rendah: null });
    if (!plan) continue;
    const reasons: string[] = [];
    if (item.swing_tier === "SUPER") {
      reasons.push(`Masuk kategori SUPER Pick${item.swing_prob != null ? ` (skor momentum ${Math.round(item.swing_prob)}%)` : ""}.`);
    } else if (item.swing_prob != null) {
      reasons.push(`Peluang momentum jangka pendek ${Math.round(item.swing_prob)}%.`);
    }
    if (item.foreign_status === "Akumulasi Masif" || item.foreign_status === "Akumulasi") {
      reasons.push(`Terdeteksi ${item.foreign_status} pada arus dana.`);
    } else if (item.cmf != null && item.cmf > 0.05) {
      reasons.push(`Tekanan beli 20 sesi positif (CMF +${item.cmf.toFixed(2)}).`);
    }
    reasons.push(`Rasio risiko ke target 2 sebesar ${plan.riskRewardRatio}.`);

    const confluence = evaluateConfluence({
      roe: item.roe,
      per: item.per,
      pbv: item.pbv,
      perubahanPct: item.perubahan_pct,
      swingProb: item.swing_prob ?? null,
      foreignFlow: item.foreign_flow ?? null,
      foreignStatus: item.foreign_status ?? null,
      cmf: item.cmf ?? null,
      newsDirection: newsDirMap.get(item.kode) ?? null,
    });

    swing.push({
      kode: item.kode,
      nama: item.nama,
      sektor: item.sektor,
      harga: item.harga,
      perubahan_pct: item.perubahan_pct,
      nilai: item.nilai,
      swing_prob: item.swing_prob ?? null,
      swing_tier: item.swing_tier ?? null,
      foreign_flow: item.foreign_flow ?? null,
      foreign_status: item.foreign_status ?? null,
      cmf: item.cmf ?? null,
      plan,
      confluence,
      reasons: reasons.slice(0, 3),
    });
    if (swing.length >= 6) break;
  }

  // 2. Top Fundamental, Dividend, and Value picks via sector-relative investment ranking
  const rankTop = (profile: "seimbang" | "dividen" | "valuasi") => {
    let ranked = rankInvestments(items, profile, "", 1e9).ranked;
    if (ranked.length < 4) {
      ranked = rankInvestments(items, profile, "", 0).ranked;
    }
    return ranked.slice(0, 6).map((cand) => toInvestItem(cand, sourceMap, newsDirMap, profile));
  };

  const fundamental = rankTop("seimbang");
  const dividen = rankTop("dividen");
  const valuasi = rankTop("valuasi");

  // 3. Top accumulation / money flow stocks
  const accumulation: ActionHubFlowItem[] = [...items]
    .filter((item) => (item.nilai ?? 0) >= 1e9 && ((item.foreign_flow ?? 0) > 0 || (item.cmf ?? 0) >= 0.1))
    .sort((a, b) => {
      const flowA = a.foreign_flow ?? 0;
      const flowB = b.foreign_flow ?? 0;
      if (flowA !== flowB) return flowB - flowA;
      return (b.cmf ?? 0) - (a.cmf ?? 0);
    })
    .slice(0, 5)
    .map((item) => ({
      kode: item.kode,
      nama: item.nama,
      sektor: item.sektor,
      harga: item.harga,
      perubahan_pct: item.perubahan_pct,
      nilai: item.nilai,
      foreign_flow: item.foreign_flow ?? null,
      foreign_status: item.foreign_status ?? null,
      cmf: item.cmf ?? null,
    }));

  // 4. Sector strength summary
  const { top: topSectors, weak: weakSectors } = computeSectors(items);

  // 5. News catalysts vs risk alerts
  const mapNews = (pick: RawNewsPickInput): ActionHubNewsItem => ({
    kode: pick.kode,
    nama: pick.nama,
    direction: pick.direction,
    reason: pick.reason,
    harga: pick.harga,
    perubahan_pct: pick.perubahan_pct,
    headline: pick.article.judul,
    publisher: pick.article.penerbit,
    url: pick.article.url,
    publishedAt: pick.article.publishedAt,
  });

  const catalysts = newsPicks.filter((p) => p.direction === "TAKE").slice(0, 4).map(mapNews);
  const risks = newsPicks.filter((p) => p.direction === "AVOID").slice(0, 4).map(mapNews);

  const validity: Record<ActionHubMode, RecommendationValidity> = {
    swing: computeRecommendationValidity(updatedAt, "swing"),
    fundamental: computeRecommendationValidity(updatedAt, "fundamental"),
    dividen: computeRecommendationValidity(updatedAt, "dividen"),
    valuasi: computeRecommendationValidity(updatedAt, "valuasi"),
  };

  return {
    updatedAt,
    universeCount: items.length,
    ihsg,
    macro,
    advice,
    validity,
    topSectors,
    weakSectors,
    swing,
    fundamental,
    dividen,
    valuasi,
    accumulation,
    catalysts,
    risks,
  };
}

/**
 * Extract top 3 recommendations from each Kompas Saham tab for objective daily track-record logging.
 */
export function extractKompasSignalsToRecord(snapshot: ActionHubResponse): KompasSignalInput[] {
  const out: KompasSignalInput[] = [];
  for (const s of snapshot.swing.slice(0, 3)) {
    out.push({
      mode: "swing",
      kode: s.kode,
      nama: s.nama,
      entryPrice: s.plan.entryHigh,
      tp1Price: s.plan.tp1Price,
      tp2Price: s.plan.tp2Price,
      slPrice: s.plan.slPrice,
      validUntil: snapshot.validity.swing.validUntil,
    });
  }
  const investModes: Array<{ mode: "fundamental" | "dividen" | "valuasi"; list: ActionHubInvestItem[] }> = [
    { mode: "fundamental", list: snapshot.fundamental },
    { mode: "dividen", list: snapshot.dividen },
    { mode: "valuasi", list: snapshot.valuasi },
  ];
  for (const { mode, list } of investModes) {
    for (const item of list.slice(0, 3)) {
      if (!item.plan) continue;
      out.push({
        mode,
        kode: item.kode,
        nama: item.nama,
        entryPrice: item.plan.entryHigh,
        tp1Price: item.plan.tp1Price,
        tp2Price: item.plan.tp2Price,
        slPrice: item.plan.slPrice,
        validUntil: snapshot.validity[mode].validUntil,
      });
    }
  }
  return out;
}
