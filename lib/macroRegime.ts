import type { MacroIndicator } from "./macro";

export type MacroRegimeSummary = {
  regime: "RISK_ON" | "NETRAL" | "RISK_OFF";
  label: string;
  score: number; // -100 (very risk-off) to +100 (very risk-on)
  summary: string;
  tailwinds: string[];
  headwinds: string[];
  availableCount: number;
};

/**
 * Evaluates live global macro indicators into an actionable IHSG regime verdict.
 * Inverse-IHSG pressure assets: USD/IDR (IDR=X), US 10Y (^TNX), DXY (DX-Y.NYB).
 * Pro-risk / commodity tailwinds: S&P 500 (^GSPC), Gold (GC=F), Brent/Crude (BZ=F / CL=F).
 */
export function evaluateMacroRegime(indicators: MacroIndicator[]): MacroRegimeSummary {
  const inverseSymbols = new Set(["IDR=X", "^TNX", "DX-Y.NYB"]);
  const tailwinds: string[] = [];
  const headwinds: string[] = [];
  let rawScore = 0;
  let availableCount = 0;

  for (const ind of indicators) {
    if (ind.status === "unavailable" || ind.changePct === null || !Number.isFinite(ind.changePct)) {
      continue;
    }
    availableCount++;
    const chg = ind.changePct;
    const absChg = Math.abs(chg);
    if (absChg < 0.08) continue; // flat noise

    const isInverse = inverseSymbols.has(ind.symbol);
    const weight = ind.symbol === "IDR=X" || ind.symbol === "^TNX" ? 22 : 16;
    const directionForIhsg = isInverse ? (chg < 0 ? 1 : -1) : chg > 0 ? 1 : -1;

    rawScore += directionForIhsg * weight * Math.min(1.5, Math.max(0.5, absChg));

    const pctStr = `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`;
    if (directionForIhsg > 0) {
      tailwinds.push(`${ind.name} (${pctStr})`);
    } else {
      headwinds.push(`${ind.name} (${pctStr})`);
    }
  }

  const score = Math.max(-100, Math.min(100, Math.round(rawScore)));

  if (availableCount === 0) {
    return {
      regime: "NETRAL",
      label: "Data Makro Belum Tersedia",
      score: 0,
      summary: "Belum ada kutipan indikator makro aktif untuk menghitung rezim pasar.",
      tailwinds,
      headwinds,
      availableCount,
    };
  }

  if (score >= 18) {
    return {
      regime: "RISK_ON",
      label: "Kondusif / Risk-On untuk IHSG",
      score,
      summary:
        "Kombinasi indikator global cenderung mendukung arus dana asing dan penguatan saham blue-chip / siklikal domestik.",
      tailwinds,
      headwinds,
      availableCount,
    };
  }

  if (score <= -18) {
    return {
      regime: "RISK_OFF",
      label: "Waspada / Risk-Off pada IHSG",
      score,
      summary:
        "Tekanan eksternal (kurs, yield global, atau indeks acuan) mendominasi. Utamakan manajemen risiko, kas, atau sektor defensif/komoditas ekspor.",
      tailwinds,
      headwinds,
      availableCount,
    };
  }

  return {
    regime: "NETRAL",
    label: "Campuran / Netral (Selektif)",
    score,
    summary:
      "Sinyal makro global saling mengimbangi. Pasar IHSG cenderung bergerak selektif mengikuti rotasi sektor dan katalis emiten.",
    tailwinds,
    headwinds,
    availableCount,
  };
}
