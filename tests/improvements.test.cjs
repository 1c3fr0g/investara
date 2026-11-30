const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

function loadLibrary(name) {
  const cache = new Map();
  const load = (filename) => {
    if (cache.has(filename)) return cache.get(filename).exports;
    const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const mod = { exports: {} };
    cache.set(filename, mod);
    const loadDep = (id) => (id.startsWith(".") ? load(path.resolve(path.dirname(filename), id + ".ts")) : require(id));
    new Function("require", "module", "exports", outputText)(loadDep, mod, mod.exports);
    return mod.exports;
  };
  return load(path.resolve(__dirname, "../lib", path.extname(name) ? name : name + ".ts"));
}

test("technical series generators compute aligned EMA, Bollinger Bands, VWAP, and RSI", () => {
  const {
    calculateEMASeries,
    calculateSMASeries,
    calculateMACDSeries,
    calculateBollingerBandsSeries,
    calculateVWAPSeries,
    calculateRSISeries,
  } = loadLibrary("technical");

  const prices = Array.from({ length: 45 }, (_, i) => 1000 + i * 10);
  const ema9 = calculateEMASeries(prices, 9);
  assert.equal(ema9.length, prices.length);
  assert.equal(ema9[7], null);
  assert.ok(typeof ema9[8] === "number" && ema9[8] > 1000);
  assert.ok(ema9[29] > ema9[8]);

  const sma20 = calculateSMASeries(prices, 20);
  assert.equal(sma20.length, prices.length);
  assert.equal(sma20[18], null);
  assert.equal(sma20[19], 1095);

  const macdSeries = calculateMACDSeries(prices, 12, 26, 9);
  assert.equal(macdSeries.length, prices.length);
  assert.equal(macdSeries[24].macd, null);
  assert.ok(typeof macdSeries[44].macd === "number" && macdSeries[44].macd > 0);
  assert.ok(typeof macdSeries[44].signal === "number");
  assert.ok(typeof macdSeries[44].hist === "number");

  const bb = calculateBollingerBandsSeries(prices, 20, 2);
  assert.equal(bb.length, prices.length);
  assert.equal(bb[18].upper, null);
  assert.ok(bb[19].upper > bb[19].middle && bb[19].middle > bb[19].lower);

  const rsi = calculateRSISeries(prices, 14);
  assert.equal(rsi.length, prices.length);
  assert.equal(rsi[13], null);
  assert.equal(rsi[14], 100); // monotonically rising prices -> RSI 100

  // VWAP resets across WIB day boundary
  const day1 = Date.parse("2026-11-24T09:05:00+07:00");
  const day2 = Date.parse("2026-11-25T09:05:00+07:00");
  const vwap = calculateVWAPSeries([
    { time: day1, high: 100, low: 100, close: 100, volume: 10 },
    { time: day1 + 60_000, high: 200, low: 200, close: 200, volume: 30 },
    { time: day2, high: 500, low: 500, close: 500, volume: 5 },
  ], true);
  assert.equal(vwap[0], 100);
  assert.equal(vwap[1], 175); // (100*10 + 200*30) / 40 = 175
  assert.equal(vwap[2], 500); // reset on new WIB trading day
});

test("portfolio CSV parser handles headers, Indonesian numbers, semicolons, and rejects invalid lines", () => {
  const { parseIndonesianNumber, parsePortfolioCsv } = loadLibrary("portfolioCsv");

  assert.equal(parseIndonesianNumber("2.694"), 2694);
  assert.equal(parseIndonesianNumber("Rp 9.500"), 9500);
  assert.equal(parseIndonesianNumber("372.55"), 372.55);
  assert.equal(parseIndonesianNumber("372,55"), 372.55);
  assert.equal(parseIndonesianNumber("10.000.000"), 10_000_000);

  const csv = [
    "Kode;Harga Beli;Lot",
    "BBCA;Rp 9.500;10",
    "bbri;4.800;25",
    "BAD;1000;5",
    "TLKM;3200;0",
    "ASII;5100;15",
  ].join("\n");

  const res = parsePortfolioCsv(csv);
  assert.deepEqual(res.items, [
    { kode: "BBCA", harga_beli: 9500, lot: 10 },
    { kode: "BBRI", harga_beli: 4800, lot: 25 },
    { kode: "ASII", harga_beli: 5100, lot: 15 },
  ]);
  assert.equal(res.errors.length, 2);

  // Also works with exported Investara semicolon CSV column order
  const exported = [
    "Kode;Nama Saham;Sektor;Lot;Lembar;Harga Beli;Harga Terkini",
    "\"BMRI\";\"Bank Mandiri\";\"Keuangan\";\"20\";\"2000\";\"6200\";\"6500\"",
  ].join("\r\n");
  const res2 = parsePortfolioCsv(exported);
  assert.deepEqual(res2.items, [{ kode: "BMRI", harga_beli: 6200, lot: 20 }]);
  assert.equal(res2.errors.length, 0);
});

test("macro regime evaluator scores risk-on, risk-off, and unavailable snapshots", () => {
  const { evaluateMacroRegime } = loadLibrary("macroRegime");

  const riskOn = evaluateMacroRegime([
    { symbol: "IDR=X", name: "USD/IDR", changePct: -0.9, status: "live" },
    { symbol: "^TNX", name: "US 10Y", changePct: -2.1, status: "live" },
    { symbol: "^GSPC", name: "S&P 500", changePct: 1.4, status: "live" },
    { symbol: "GC=F", name: "Emas", changePct: 0.8, status: "live" },
  ]);
  assert.equal(riskOn.regime, "RISK_ON");
  assert.ok(riskOn.score > 18);
  assert.ok(riskOn.tailwinds.length >= 3);

  const riskOff = evaluateMacroRegime([
    { symbol: "IDR=X", name: "USD/IDR", changePct: 1.3, status: "live" },
    { symbol: "^TNX", name: "US 10Y", changePct: 2.5, status: "live" },
    { symbol: "DX-Y.NYB", name: "DXY", changePct: 1.0, status: "live" },
  ]);
  assert.equal(riskOff.regime, "RISK_OFF");
  assert.ok(riskOff.score < -18);

  const empty = evaluateMacroRegime([
    { symbol: "IDR=X", name: "USD/IDR", changePct: null, status: "unavailable" },
  ]);
  assert.equal(empty.regime, "NETRAL");
  assert.equal(empty.availableCount, 0);
});

test("deployment readiness validates hosted requirements without leaking secrets", () => {
  const { checkDeploymentReadiness } = loadLibrary("envCheck");

  const hostedMissing = checkDeploymentReadiness({ VERCEL: "1", NODE_ENV: "production" });
  assert.equal(hostedMissing.ready, false);
  assert.ok(hostedMissing.warnings.some((w) => w.includes("AUTH_SECRET")));
  assert.ok(hostedMissing.warnings.some((w) => w.includes("DATABASE")));

  const hostedOk = checkDeploymentReadiness({
    VERCEL: "1",
    NODE_ENV: "production",
    AUTH_SECRET: "super-secret-production-key-123456",
    TURSO_DATABASE_URL: "libsql://investara-prod.turso.io",
    TURSO_AUTH_TOKEN: "token-xyz",
    ALERT_PUSH_SUBJECT: "mailto:admin@investara.id",
    GEMINI_API_KEY: "AIza-test",
  });
  assert.equal(hostedOk.ready, true);
  assert.equal(hostedOk.warnings.length, 0);
  // Ensure secret values are never echoed into notes or warnings
  assert.equal(JSON.stringify(hostedOk).includes("super-secret-production-key"), false);
  assert.equal(JSON.stringify(hostedOk).includes("token-xyz"), false);
  assert.equal(JSON.stringify(hostedOk).includes("AIza-test"), false);
});

test("binance klines parser normalizes pairs, intervals, sorts ascending, and deduplicates", () => {
  const {
    normalizeBinanceInterval,
    normalizeBinancePair,
    parseBinanceKlines,
    parseBybitKlines,
    parseCoinbaseCandles,
  } = loadLibrary("binanceChart");

  assert.deepEqual(normalizeBinancePair("BINANCE:BTCUSDT"), { symbol: "BTC", pair: "BTCUSDT" });
  assert.deepEqual(normalizeBinancePair("eth-usd"), { symbol: "ETH", pair: "ETHUSDT" });
  assert.deepEqual(normalizeBinancePair("matic"), { symbol: "MATIC", pair: "POLUSDT" });
  assert.deepEqual(normalizeBinancePair("USDT"), { symbol: "USDT", pair: "USDTUSDT" });

  assert.equal(normalizeBinanceInterval("60"), "1h");
  assert.equal(normalizeBinanceInterval("D"), "1d");
  assert.equal(normalizeBinanceInterval("invalid"), "15m");

  const parsed = parseBinanceKlines([
    [1700000060000, "101", "105", "100", "104", "20.5"],
    [1700000000000, "100", "102", "99", "101", "10"],
    [1700000060000, "101", "106", "100", "105.5", "25.0"],
    [1700000120000, "0", "10", "5", "8", "1"],
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].time, 1700000000);
  assert.equal(parsed[1].time, 1700000060);
  assert.equal(parsed[1].close, 105.5);
  assert.equal(parsed[1].volume, 25);

  const bybit = parseBybitKlines({
    result: {
      list: [
        ["1700000060000", "0.15", "0.16", "0.14", "0.155", "1200"],
        ["1700000000000", "0.14", "0.15", "0.13", "0.15", "900"],
      ],
    },
  });
  assert.equal(bybit.length, 2);
  assert.equal(bybit[0].time, 1700000000);
  assert.equal(bybit[1].close, 0.155);

  const cb = parseCoinbaseCandles([
    [1700000060, 0.999, 1.001, 1.0, 1.0002, 5000],
    [1700000000, 0.998, 1.0005, 0.9995, 1.0, 4200],
  ]);
  assert.equal(cb.length, 2);
  assert.equal(cb[0].time, 1700000000);
  assert.equal(cb[1].close, 1.0002);
});

test("resolveTradingViewSymbol maps all stocks, IHSG index, and all 42 crypto coins accurately", () => {
  const { resolveTradingViewSymbol } = loadLibrary("tvSymbol");

  assert.equal(resolveTradingViewSymbol("BBCA", "stock"), "IDX:BBCA");
  assert.equal(resolveTradingViewSymbol("IDX:ANTM", "stock"), "IDX:ANTM");
  assert.equal(resolveTradingViewSymbol("IHSG", "index"), "IDX:COMPOSITE");
  assert.equal(resolveTradingViewSymbol("^JKSE", "index"), "IDX:COMPOSITE");

  assert.equal(resolveTradingViewSymbol("BTC", "crypto"), "BINANCE:BTCUSDT");
  assert.equal(resolveTradingViewSymbol("ETH", "crypto"), "BINANCE:ETHUSDT");
  assert.equal(resolveTradingViewSymbol("KAS", "crypto"), "BYBIT:KASUSDT");
  assert.equal(resolveTradingViewSymbol("USDT", "crypto"), "COINBASE:USDTUSD");
  assert.equal(resolveTradingViewSymbol("MATIC", "crypto"), "BINANCE:POLUSDT");
  assert.equal(resolveTradingViewSymbol("RNDR", "crypto"), "BINANCE:RENDERUSDT");
  assert.equal(resolveTradingViewSymbol("W", "crypto"), "BINANCE:WUSDT");
  assert.equal(resolveTradingViewSymbol("1MBABYDOGE", "crypto"), "BINANCE:1MBABYDOGEUSDT");
  assert.equal(resolveTradingViewSymbol("1000CHEEMS", "crypto"), "BINANCE:1000CHEEMSUSDT");

  // Ensure every coin in web/lib/crypto.ts resolves to a valid EXCHANGE:PAIR format
  const cryptoSrc = readFileSync(path.resolve(__dirname, "../lib/crypto.ts"), "utf8");
  const coins = [...new Set([...cryptoSrc.matchAll(/symbol:\s*"([A-Z0-9]+)"/g)].map((m) => m[1]))];
  assert.ok(coins.length >= 40);
  for (const coin of coins) {
    const resolved = resolveTradingViewSymbol(coin, "crypto");
    assert.match(resolved, /^(BINANCE|BYBIT|COINBASE):[A-Z0-9]+$/);
  }
});
