import { USD_TO_IDR } from "./cryptoCurrency";
import type { CryptoFearGreed, CryptoItem } from "./types";

export type CryptoHubMode = "momentum" | "rebound" | "volume" | "bluechip";

export type CryptoPricePlan = {
  entryLowUsd: number;
  entryHighUsd: number;
  tp1Usd: number;
  tp1Pct: number;
  tp2Usd: number;
  tp2Pct: number;
  slUsd: number;
  slPct: number;
  riskRewardRatio: string;
  basis: string;
};

export type CryptoValidity = {
  updatedAt: number;
  validUntil: number;
  durationLabel: string;
  invalidationNote: string;
};

export type CryptoHubCandidate = {
  symbol: string;
  name: string;
  category: string;
  priceUsd: number;
  priceIdr: number;
  change24h: number | null;
  volume24hUsd: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  quoteSource: string;
  plan: CryptoPricePlan;
  reasons: string[];
};

export type CryptoHubAdvice = {
  headline: string;
  actionTip: string;
  preferredMode: CryptoHubMode;
  maxRiskPerTradePct: number;
};

export type CryptoActionHubResponse = {
  updatedAt: number;
  universeCount: number;
  btc: {
    priceUsd: number | null;
    priceIdr: number | null;
    change24h: number | null;
  };
  fearGreed: CryptoFearGreed;
  advice: CryptoHubAdvice;
  validity: Record<CryptoHubMode, CryptoValidity>;
  momentum: CryptoHubCandidate[];
  rebound: CryptoHubCandidate[];
  volume: CryptoHubCandidate[];
  bluechip: CryptoHubCandidate[];
};

export type CryptoPositionPlan = {
  quantity: number;
  usedUsd: number;
  usedIdr: number;
  estProfitTp2Usd: number;
  estProfitTp2Idr: number;
  estLossSlUsd: number;
  estLossSlIdr: number;
};

const STABLECOINS = new Set([
  "USDT",
  "USDC",
  "FDUSD",
  "TUSD",
  "BUSD",
  "DAI",
  "USDP",
  "USDE",
  "USD1",
  "EUR",
  "EURI",
  "AEUR",
  "XUSD",
  "BFUSD",
  "RLUSD",
]);

const BLUECHIPS = new Set([
  "BTC",
  "ETH",
  "SOL",
  "BNB",
  "XRP",
  "ADA",
  "AVAX",
  "LINK",
  "SUI",
  "TON",
  "DOT",
  "NEAR",
  "UNI",
  "AAVE",
  "TRX",
  "DOGE",
]);

export function roundCryptoPrice(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (price >= 1000) return Number(price.toFixed(2));
  if (price >= 1) return Number(price.toFixed(4));
  if (price >= 0.01) return Number(price.toFixed(5));
  if (price >= 0.0001) return Number(price.toFixed(7));
  return Number(price.toFixed(9));
}

export function computeCryptoPricePlan(params: {
  priceUsd: number;
  low24hUsd: number | null;
  high24hUsd: number | null;
  mode: CryptoHubMode;
}): CryptoPricePlan {
  const { priceUsd, low24hUsd, high24hUsd, mode } = params;
  const rangePct =
    low24hUsd && high24hUsd && low24hUsd > 0 && high24hUsd > low24hUsd
      ? Math.min(18, Math.max(3, ((high24hUsd - low24hUsd) / priceUsd) * 100))
      : 6;

  const entryDropPct = mode === "bluechip" ? 2.5 : mode === "rebound" ? 2.0 : 1.5;
  const tp2PctRaw =
    mode === "bluechip"
      ? Math.max(8, Math.min(18, rangePct * 1.6))
      : mode === "rebound"
      ? Math.max(5, Math.min(14, rangePct * 1.15))
      : Math.max(4, Math.min(12, rangePct * 1.05));
  const slPctRaw =
    mode === "bluechip"
      ? Math.max(4.5, Math.min(9, rangePct * 0.85))
      : Math.max(3, Math.min(6.5, rangePct * 0.6));

  const entryLowUsd = roundCryptoPrice(priceUsd * (1 - entryDropPct / 100));
  const entryHighUsd = roundCryptoPrice(priceUsd);
  const tp1Usd = roundCryptoPrice(entryHighUsd * (1 + (tp2PctRaw * 0.5) / 100));
  const tp2Usd = roundCryptoPrice(entryHighUsd * (1 + tp2PctRaw / 100));
  const slCandidate = low24hUsd && low24hUsd < entryLowUsd && low24hUsd >= entryHighUsd * 0.91
    ? low24hUsd * 0.992
    : entryHighUsd * (1 - slPctRaw / 100);
  const slUsd = roundCryptoPrice(Math.min(entryLowUsd * 0.985, slCandidate));

  const tp1Pct = Number((((tp1Usd / entryHighUsd) - 1) * 100).toFixed(1));
  const tp2Pct = Number((((tp2Usd / entryHighUsd) - 1) * 100).toFixed(1));
  const slPct = Number((((slUsd / entryHighUsd) - 1) * 100).toFixed(1));
  const risk = Math.max(1e-9, entryHighUsd - slUsd);
  const reward = Math.max(1e-9, tp2Usd - entryHighUsd);
  const riskRewardRatio = `1 : ${(reward / risk).toFixed(2)}`;

  const basis =
    mode === "rebound"
      ? "Skenario pantulan support 24 jam"
      : mode === "bluechip"
      ? "Rencana akumulasi tren 7 hari (volatilitas 24h)"
      : mode === "volume"
      ? "Mengikuti arus likuiditas tertinggi Binance"
      : "Mengikuti rentang volatilitas breakout 24 jam";

  return {
    entryLowUsd,
    entryHighUsd,
    tp1Usd,
    tp1Pct,
    tp2Usd,
    tp2Pct,
    slUsd,
    slPct,
    riskRewardRatio,
    basis,
  };
}

export function calculateCryptoPosition(params: {
  amountUsd: number;
  sizingMode: "budget" | "risk";
  entryUsd: number;
  tp2Usd: number;
  slUsd: number;
}): CryptoPositionPlan {
  const { amountUsd, sizingMode, entryUsd, tp2Usd, slUsd } = params;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0 || !Number.isFinite(entryUsd) || entryUsd <= 0) {
    return {
      quantity: 0,
      usedUsd: 0,
      usedIdr: 0,
      estProfitTp2Usd: 0,
      estProfitTp2Idr: 0,
      estLossSlUsd: 0,
      estLossSlIdr: 0,
    };
  }

  let quantity = 0;
  if (sizingMode === "risk") {
    const riskPerCoin = entryUsd - slUsd;
    if (riskPerCoin <= 0) {
      return {
        quantity: 0,
        usedUsd: 0,
        usedIdr: 0,
        estProfitTp2Usd: 0,
        estProfitTp2Idr: 0,
        estLossSlUsd: 0,
        estLossSlIdr: 0,
      };
    }
    quantity = amountUsd / riskPerCoin;
  } else {
    quantity = amountUsd / entryUsd;
  }

  const usedUsd = quantity * entryUsd;
  const estProfitTp2Usd = Math.max(0, (tp2Usd - entryUsd) * quantity);
  const estLossSlUsd = Math.max(0, (entryUsd - slUsd) * quantity);

  return {
    quantity,
    usedUsd: Number(usedUsd.toFixed(2)),
    usedIdr: Math.round(usedUsd * USD_TO_IDR),
    estProfitTp2Usd: Number(estProfitTp2Usd.toFixed(2)),
    estProfitTp2Idr: Math.round(estProfitTp2Usd * USD_TO_IDR),
    estLossSlUsd: Number(estLossSlUsd.toFixed(2)),
    estLossSlIdr: Math.round(estLossSlUsd * USD_TO_IDR),
  };
}

export function buildCryptoAdvice(fg: CryptoFearGreed): CryptoHubAdvice {
  const val = fg.value ?? 50;
  if (val <= 30) {
    return {
      headline: `Pasar Takut (${val}/100) — Peluang Akumulasi Bertahap & Rebound`,
      actionTip:
        "Sentimen Fear sering menciptakan harga diskon di koin Blue-Chip dan pantulan Oversold. Cicil perlahan dan disiplin Stop Loss.",
      preferredMode: "bluechip",
      maxRiskPerTradePct: 1,
    };
  }
  if (val >= 70) {
    return {
      headline: `Pasar Euforia (${val}/100) — Ambil Profit Bertahap & Hindari FOMO`,
      actionTip:
        "Momentum sedang panas, namun rawan koreksi mendadak. Fokus koin bervolume tinggi, ketat pasang Stop Loss, dan jangan kejar koin yang sudah +30%.",
      preferredMode: "volume",
      maxRiskPerTradePct: 1.5,
    };
  }
  return {
    headline: `Sentimen Netral (${val}/100) — Selektif Ikuti Breakout & Volume`,
    actionTip:
      "Pasar kripto bergerak rotasional. Utamakan koin likuid di Binance Spot yang punya dorongan volume nyata.",
    preferredMode: "momentum",
    maxRiskPerTradePct: 2,
  };
}

function toCandidate(item: CryptoItem, mode: CryptoHubMode): CryptoHubCandidate {
  const plan = computeCryptoPricePlan({
    priceUsd: item.price_usd,
    low24hUsd: item.low_24h_usd,
    high24hUsd: item.high_24h_usd,
    mode,
  });

  const reasons: string[] = [];
  if (item.volume_24h_usd != null && item.volume_24h_usd > 0) {
    const volM = item.volume_24h_usd / 1_000_000;
    reasons.push(`Likuiditas 24 jam kuat ($${volM >= 1000 ? (volM / 1000).toFixed(1) + "B" : volM.toFixed(1) + "M"} di ${item.quoteSource}).`);
  }
  if (mode === "momentum" && item.change_24h != null) {
    reasons.push(`Breakout sehat +${item.change_24h.toFixed(2)}% dalam 24 jam (belum terlalu parabolik).`);
  } else if (mode === "rebound" && item.change_24h != null) {
    reasons.push(`Koreksi ${item.change_24h.toFixed(2)}% — mendekati area support 24 jam untuk peluang pantulan.`);
  } else if (mode === "bluechip") {
    reasons.push(`Aset kripto kapitalisasi besar (${item.category}) cocok untuk akumulasi tren.`);
  } else {
    reasons.push(`Arus transaksi tertinggi 24 jam — spread tipis & mudah dieksekusi.`);
  }

  return {
    symbol: item.symbol,
    name: item.name,
    category: item.category,
    priceUsd: item.price_usd,
    priceIdr: item.price_idr,
    change24h: item.change_24h,
    volume24hUsd: item.volume_24h_usd,
    high24hUsd: item.high_24h_usd,
    low24hUsd: item.low_24h_usd,
    quoteSource: item.quoteSource,
    plan,
    reasons,
  };
}

export function buildCryptoActionHubSnapshot(params: {
  items: CryptoItem[];
  fearGreed: CryptoFearGreed;
  updatedAt: number;
}): CryptoActionHubResponse {
  const { items, fearGreed, updatedAt } = params;
  const tradable = items.filter(
    (c) => !STABLECOINS.has(c.symbol.toUpperCase()) && Number.isFinite(c.price_usd) && c.price_usd > 0
  );

  const btcItem = items.find((c) => c.symbol === "BTC");

  const liquid = tradable.filter((c) => (c.volume_24h_usd ?? 0) >= 3_000_000);
  const pool = liquid.length >= 6 ? liquid : tradable;

  // 1. Breakout Momentum (+1.5% to +22%, high volume)
  const momentumQualified = pool
    .filter((c) => (c.change_24h ?? 0) >= 1.5 && (c.change_24h ?? 0) <= 22)
    .sort((a, b) => ((b.change_24h ?? 0) * Math.log10((b.volume_24h_usd ?? 10) + 10)) - ((a.change_24h ?? 0) * Math.log10((a.volume_24h_usd ?? 10) + 10)));
  const momentumSeen = new Set(momentumQualified.map((c) => c.symbol));
  const momentumRaw =
    momentumQualified.length >= 6
      ? momentumQualified
      : [...momentumQualified, ...pool.filter((c) => !momentumSeen.has(c.symbol)).sort((a, b) => (b.change_24h ?? -999) - (a.change_24h ?? -999))];

  // 2. Oversold Rebound (-3% to -22%, liquid — highest volume first)
  const reboundQualified = pool
    .filter((c) => (c.change_24h ?? 0) <= -3 && (c.change_24h ?? 0) >= -22)
    .sort((a, b) => (b.volume_24h_usd ?? 0) - (a.volume_24h_usd ?? 0));
  const reboundSeen = new Set(reboundQualified.map((c) => c.symbol));
  const reboundRaw =
    reboundQualified.length >= 6
      ? reboundQualified
      : [...reboundQualified, ...pool.filter((c) => !reboundSeen.has(c.symbol)).sort((a, b) => (a.change_24h ?? 999) - (b.change_24h ?? 999))];

  // 3. Volume Leader
  const volumeRaw = [...tradable].sort((a, b) => (b.volume_24h_usd ?? 0) - (a.volume_24h_usd ?? 0));

  // 4. Blue-Chip Trend
  const bluechipRaw = tradable
    .filter((c) => BLUECHIPS.has(c.symbol.toUpperCase()))
    .sort((a, b) => (b.volume_24h_usd ?? 0) - (a.volume_24h_usd ?? 0));

  const HOUR = 60 * 60 * 1000;
  const validity: Record<CryptoHubMode, CryptoValidity> = {
    momentum: {
      updatedAt,
      validUntil: updatedAt + 24 * HOUR,
      durationLabel: "24 jam (pasar kripto 24/7)",
      invalidationNote: "Batal lebih cepat jika menyentuh TP2 atau menembus Stop Loss.",
    },
    rebound: {
      updatedAt,
      validUntil: updatedAt + 24 * HOUR,
      durationLabel: "24 jam (pantulan jangka pendek)",
      invalidationNote: "Batal bila support 24 jam jebol menembus Stop Loss.",
    },
    volume: {
      updatedAt,
      validUntil: updatedAt + 24 * HOUR,
      durationLabel: "24 jam (rotasi volume Binance)",
      invalidationNote: "Perbarui daftar saat pergantian sesi volume harian.",
    },
    bluechip: {
      updatedAt,
      validUntil: updatedAt + 7 * 24 * HOUR,
      durationLabel: "7 hari (akumulasi tren)",
      invalidationNote: "Evaluasi ulang bila BTC/pasar berubah arah menembus batas risiko.",
    },
  };

  return {
    updatedAt,
    universeCount: items.length,
    btc: {
      priceUsd: btcItem?.price_usd ?? null,
      priceIdr: btcItem?.price_idr ?? null,
      change24h: btcItem?.change_24h ?? null,
    },
    fearGreed,
    advice: buildCryptoAdvice(fearGreed),
    validity,
    momentum: momentumRaw.slice(0, 6).map((c) => toCandidate(c, "momentum")),
    rebound: reboundRaw.slice(0, 6).map((c) => toCandidate(c, "rebound")),
    volume: volumeRaw.slice(0, 6).map((c) => toCandidate(c, "volume")),
    bluechip: bluechipRaw.slice(0, 6).map((c) => toCandidate(c, "bluechip")),
  };
}
