export type TvAssetType = "stock" | "crypto" | "index";

/**
 * Verified TradingView symbols for crypto coins that are not listed on BINANCE:*USDT
 * or have rebranded ticker symbols.
 */
const CRYPTO_TV_OVERRIDES: Record<string, string> = {
  KAS: "BYBIT:KASUSDT",
  USDT: "COINBASE:USDTUSD",
  MATIC: "BINANCE:POLUSDT",
  RNDR: "BINANCE:RENDERUSDT",
};

export function cleanAssetSymbol(symbol: string): string {
  const upper = symbol
    .toUpperCase()
    .trim()
    .replace(/^(?:IDX|BINANCE|BYBIT|COINBASE|OKX|KUCOIN):/i, "")
    .replace(/-USD$/i, "");
  return upper === "USDT" ? "USDT" : upper.replace(/(?<=.)USDT$/i, "");
}

/**
 * Resolves any IDX stock, IHSG index, or crypto coin into a valid TradingView symbol.
 */
export function resolveTradingViewSymbol(symbol: string, type: TvAssetType = "stock"): string {
  const raw = symbol.toUpperCase().trim();

  if (type === "index") {
    if (raw === "IHSG" || raw === "COMPOSITE" || raw === "^JKSE" || raw === "IDX:COMPOSITE") {
      return "IDX:COMPOSITE";
    }
    return raw.includes(":") ? raw : `IDX:${raw}`;
  }

  if (type === "crypto") {
    if (raw.includes(":")) return raw;
    const base = raw === "USDT" ? "USDT" : cleanAssetSymbol(raw);
    if (CRYPTO_TV_OVERRIDES[base]) return CRYPTO_TV_OVERRIDES[base];
    return `BINANCE:${base}USDT`;
  }

  // IDX Stocks
  return raw.startsWith("IDX:") ? raw : `IDX:${cleanAssetSymbol(raw)}`;
}
