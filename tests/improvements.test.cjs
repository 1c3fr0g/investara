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

test("actionHub computes lot sizing, regime strategy advice, and unified recommendations", () => {
  const {
    calculatePositionPlan,
    calculateRiskBasedPositionPlan,
    computeInvestmentPricePlan,
    computeRecommendationValidity,
    evaluateConfluence,
    buildStrategyAdvice,
    buildActionHubSnapshot,
  } = loadLibrary("actionHub");

  // 0. Validity dates always land on BEI weekday close (16:00 WIB = 09:00 UTC)
  // Wed Dec 2, 2026 09:00 WIB (02:00 UTC) + 5 trading days = Wed Dec 9, 2026 16:00 WIB (09:00 UTC)
  const wedMorning = Date.UTC(2026, 11, 2, 2, 0, 0);
  const swingValidity = computeRecommendationValidity(wedMorning, "swing");
  assert.equal(swingValidity.updatedAt, wedMorning);
  assert.equal(swingValidity.validUntil, Date.UTC(2026, 11, 9, 9, 0, 0));
  const fundValidity = computeRecommendationValidity(wedMorning, "fundamental");
  assert.ok(fundValidity.validUntil > swingValidity.validUntil);
  const validDow = new Date(fundValidity.validUntil + 7 * 3600 * 1000).getUTCDay();
  assert.ok(validDow >= 1 && validDow <= 5);

  // 0a. Risk-based lot sizing caps max loss when Stop Loss hits
  // Entry 2720, SL 2660 -> risk per lot = 60 * 100 = Rp 6.000 -> Rp 250.000 / 6.000 = 41 lots
  const riskPlan = calculateRiskBasedPositionPlan(250_000, 2720, 2760, 2810, 2660);
  assert.equal(riskPlan.lots, 41);
  assert.ok(riskPlan.estLossSl <= 250_000);
  assert.equal(calculateRiskBasedPositionPlan(250_000, 2720, 2760, 2810, 2720).lots, 0);

  // 0b. 4-pillar confluence flags AVOID news as bad and 4/4 aligned as good
  const goodConf = evaluateConfluence({
    roe: 18,
    per: 11,
    pbv: 1.8,
    perubahanPct: 1.0,
    swingProb: 84,
    foreignStatus: "Akumulasi Masif",
    newsDirection: "TAKE",
  });
  assert.equal(goodConf.alignedCount, 4);
  assert.equal(goodConf.tone, "good");

  const avoidConf = evaluateConfluence({
    roe: 18,
    per: 11,
    perubahanPct: 1.0,
    foreignStatus: "Akumulasi",
    newsDirection: "AVOID",
  });
  assert.equal(avoidConf.tone, "bad");
  assert.match(avoidConf.verdict, /Berita Risiko/i);

  // 0. Investment Entry / Target / SL plan respects IDX tick rules and sector convergence
  const investPlan = computeInvestmentPricePlan({
    harga: 5000,
    score: 80,
    mode: "valuasi",
    per: 8,
    sectorMedianPer: 12,
    yieldPct: 4.5,
  });
  assert.ok(investPlan);
  assert.ok(investPlan.entryLow < investPlan.entryHigh);
  assert.ok(investPlan.tp1Price > investPlan.entryHigh);
  assert.ok(investPlan.tp2Price > investPlan.tp1Price);
  assert.ok(investPlan.slPrice < investPlan.entryLow);
  assert.equal(investPlan.tp1Price % 25, 0);
  assert.equal(investPlan.tp2Price % 25, 0);
  assert.match(investPlan.basis, /PER sektor/i);

  // 1. IDX Lot sizing (1 lot = 100 shares)
  const plan = calculatePositionPlan(5_000_000, 2720, 2760, 2810, 2660);
  assert.equal(plan.lots, 18); // 18 * 100 * 2720 = 4,896,000
  assert.equal(plan.shares, 1800);
  assert.equal(plan.usedCapital, 4_896_000);
  assert.equal(plan.estProfitTp2, (2810 - 2720) * 1800);
  assert.equal(plan.estLossSl, (2720 - 2660) * 1800);

  // Zero/invalid budget edge case
  assert.equal(calculatePositionPlan(0, 2720, 2760, 2810, 2660).lots, 0);

  // 2. Macro strategy advice adapts to RISK_ON vs RISK_OFF
  const riskOnAdvice = buildStrategyAdvice({
    regime: "RISK_ON",
    label: "Risk-On",
    score: 40,
    summary: "",
    tailwinds: [],
    headwinds: [],
    availableCount: 4,
  });
  assert.equal(riskOnAdvice.preferredMode, "swing");
  assert.equal(riskOnAdvice.maxRiskPerTradePct, 2);

  const riskOffAdvice = buildStrategyAdvice({
    regime: "RISK_OFF",
    label: "Risk-Off",
    score: -45,
    summary: "",
    tailwinds: [],
    headwinds: [],
    availableCount: 4,
  });
  assert.equal(riskOffAdvice.preferredMode, "dividen");
  assert.equal(riskOffAdvice.maxRiskPerTradePct, 1);

  // 3. Snapshot separates news catalysts & risks and ranks swing + sectors
  const baseItem = (kode, overrides = {}) => ({
    kode,
    nama: `PT ${kode} Tbk`,
    papan: "Utama",
    sektor: "Keuangan",
    harga: 2500,
    perubahan_pct: 1.8,
    mcap: 100e12,
    per: 10,
    pbv: 1.5,
    yield_pct: 5.2,
    volume: 15_000_000,
    nilai: 35e9,
    roe: 18,
    margin: 22,
    der: 80,
    payout: 55,
    laba_growth: 14,
    pendapatan_growth: 12,
    ex_akan: null,
    ex_lalu: null,
    bayar_akan: null,
    bayar_lalu: null,
    cmf: 0.18,
    foreign_flow: 12e9,
    foreign_status: "Akumulasi",
    swing_prob: 82,
    swing_tier: "SUPER",
    ...overrides,
  });

  const sampleItems = [
    baseItem("BBCA", { harga: 9800, perubahan_pct: 1.0, foreign_status: "Akumulasi Masif", foreign_flow: 30e9 }),
    baseItem("BMRI", { harga: 6400, perubahan_pct: 1.6, foreign_flow: 8e9 }),
    baseItem("BBRI", { harga: 4500, perubahan_pct: 1.1, yield_pct: 7.5 }),
    baseItem("BBNI", { harga: 5100, perubahan_pct: 0.9, per: 8.5, pbv: 1.1 }),
    baseItem("BRIS", { harga: 2800, perubahan_pct: 2.5, roe: 16, laba_growth: 20 }),
    baseItem("BTPS", { harga: 1200, perubahan_pct: -0.5, per: 7.0, pbv: 0.9 }),
  ];

  const snap = buildActionHubSnapshot({
    items: sampleItems,
    ihsg: { harga: 7250, perubahan: 45, perubahan_pct: 0.62, waktu: 1700000000000 },
    macro: {
      regime: "RISK_ON",
      label: "Kondusif / Risk-On untuk IHSG",
      score: 32,
      summary: "Kondusif",
      tailwinds: ["S&P 500 (+1.0%)"],
      headwinds: [],
      availableCount: 4,
    },
    newsPicks: [
      {
        kode: "BBCA",
        nama: "PT BBCA Tbk",
        direction: "TAKE",
        reason: "Laba bersih tumbuh kuat",
        harga: 9800,
        perubahan_pct: 2.1,
        article: { judul: "Laba BBCA Naik 14%", penerbit: "Kontan", url: "https://example.com/1", publishedAt: 1700000000000 },
      },
      {
        kode: "BTPS",
        nama: "PT BTPS Tbk",
        direction: "AVOID",
        reason: "Tekanan laba turun",
        harga: 1200,
        perubahan_pct: -0.5,
        article: { judul: "Laba BTPS Tertekan", penerbit: "Bisnis", url: "https://example.com/2", publishedAt: 1700000000000 },
      },
    ],
    updatedAt: 1700000000000,
  });

  assert.equal(snap.universeCount, 6);
  assert.ok(snap.swing.length > 0);
  assert.equal(snap.swing[0].kode, "BBCA");
  assert.ok(snap.swing[0].plan.tp2Price > snap.swing[0].plan.entryHigh);
  assert.ok(snap.swing[0].plan.slPrice < snap.swing[0].plan.entryHigh);
  assert.ok(snap.fundamental.length > 0);
  assert.ok(snap.fundamental[0].plan);
  assert.ok(snap.fundamental[0].plan.tp2Price > snap.fundamental[0].plan.entryHigh);
  assert.ok(snap.fundamental[0].plan.slPrice < snap.fundamental[0].plan.entryLow);
  assert.ok(snap.dividen.length > 0);
  assert.ok(snap.dividen[0].plan);
  assert.ok(snap.valuasi.length > 0);
  assert.ok(snap.valuasi[0].plan);
  assert.equal(snap.catalysts.length, 1);
  assert.equal(snap.catalysts[0].kode, "BBCA");
  assert.equal(snap.risks.length, 1);
  assert.equal(snap.risks[0].kode, "BTPS");
  assert.equal(snap.topSectors[0].nama, "Keuangan");
  assert.ok(snap.validity.swing.validUntil > snap.updatedAt);
  assert.ok(snap.validity.fundamental.validUntil > snap.validity.swing.validUntil);
});

test("portfolioAnalytics computes Average Down BEP, Portfolio Health warnings, and FIFO Win-Rate", () => {
  const {
    calculateAverageDown,
    evaluatePortfolioHealth,
    computePersonalTradeStats,
  } = loadLibrary("portfolioAnalytics");

  // 1. Average Down: 10 lots @ 3000 + 10 lots @ 2600 -> avg 2800, BEP from 2600 = +7.69%
  const avg = calculateAverageDown({
    currentAvgPrice: 3000,
    currentLots: 10,
    addPrice: 2600,
    addLots: 10,
    lotSize: 100,
  });
  assert.equal(avg.valid, true);
  assert.equal(avg.totalLots, 20);
  assert.equal(avg.newAvgPrice, 2800);
  assert.equal(avg.bepGainNeededPct, 7.69);

  // 2. Portfolio Health detects concentration & computes annual dividend
  const health = evaluatePortfolioHealth([
    { kode: "BBCA", sektor: "Keuangan", nilai: 70_000_000, modal: 60_000_000, divTahun: 2_400_000 },
    { kode: "TLKM", sektor: "Infrastruktur", nilai: 30_000_000, modal: 30_000_000, divTahun: 1_200_000 },
  ]);
  assert.equal(health.maxStock.kode, "BBCA");
  assert.equal(health.maxStock.weightPct, 70);
  assert.equal(health.estimatedAnnualDividend, 3_600_000);
  assert.equal(health.portfolioYieldPct, 3.6);
  assert.ok(health.warnings.some((w) => /BBCA/.test(w)));

  // 3. Personal Trade Stats (FIFO Win-Rate & Profit Factor)
  const stats = computePersonalTradeStats(
    [
      { kode: "BBCA", tipe: "BELI", harga: 9000, lot: 10, fee: 0, tanggal: "2026-10-01", created_at: 1 },
      { kode: "BBCA", tipe: "JUAL", harga: 9500, lot: 10, fee: 0, tanggal: "2026-10-10", created_at: 2 },
      { kode: "ANTM", tipe: "BELI", harga: 2800, lot: 10, fee: 0, tanggal: "2026-10-11", created_at: 3 },
      { kode: "ANTM", tipe: "JUAL", harga: 2700, lot: 10, fee: 0, tanggal: "2026-10-12", created_at: 4 },
    ],
    100
  );
  assert.equal(stats.closedCount, 2);
  assert.equal(stats.winCount, 1);
  assert.equal(stats.lossCount, 1);
  assert.equal(stats.winRatePct, 50);
  assert.equal(stats.profitFactor, 5); // +500k / 100k = 5.0x
  assert.equal(stats.bestTicker.kode, "BBCA");
  assert.equal(stats.worstTicker.kode, "ANTM");
});

test("cryptoActionHub filters stablecoins, builds 4 crypto strategies, and computes risk sizing", () => {
  const {
    calculateCryptoPosition,
    buildCryptoActionHubSnapshot,
  } = loadLibrary("cryptoActionHub");

  const mkCoin = (symbol, price_usd, change_24h, volume_24h_usd, category = "Layer 1") => ({
    rank: 1,
    symbol,
    name: symbol,
    category,
    price_usd,
    price_idr: price_usd * 15850,
    change_24h,
    change_7d: null,
    high_24h_usd: price_usd * 1.04,
    low_24h_usd: price_usd * 0.96,
    high_24h_idr: null,
    low_24h_idr: null,
    volume_24h_usd,
    volume_24h_idr: null,
    market_cap_usd: null,
    market_cap_idr: null,
    circulating_supply: null,
    max_supply: null,
    ath_usd: null,
    ath_date: null,
    atl_usd: null,
    atl_date: null,
    ath_change_pct: null,
    sparkline: [],
    icon_url: "",
    quoteSource: "Binance Spot",
    quoteCurrency: "USDT",
    observedAt: 1700000000000,
    stale: false,
  });

  const snap = buildCryptoActionHubSnapshot({
    items: [
      mkCoin("USDT", 1.0, 0.01, 9_000_000_000, "Stablecoin"),
      mkCoin("BTC", 95000, 3.2, 2_500_000_000, "Layer 1"),
      mkCoin("ETH", 3400, 4.5, 1_800_000_000, "Layer 1"),
      mkCoin("SOL", 210, 6.8, 900_000_000, "Layer 1"),
      mkCoin("SUI", 3.5, -7.2, 250_000_000, "Layer 1"),
      mkCoin("DOGE", 0.35, -5.5, 600_000_000, "Meme"),
    ],
    fearGreed: { value: 55, sentiment: "Netral", observedAt: 1700000000000, stale: false },
    updatedAt: 1700000000000,
  });

  assert.equal(snap.btc.priceUsd, 95000);
  assert.ok(snap.momentum.every((c) => c.symbol !== "USDT"));
  assert.ok(snap.volume.every((c) => c.symbol !== "USDT"));
  assert.ok(snap.momentum[0].plan.tp2Usd > snap.momentum[0].plan.entryHighUsd);
  assert.ok(snap.momentum[0].plan.slUsd < snap.momentum[0].plan.entryLowUsd);
  assert.equal(snap.rebound[0].symbol, "DOGE"); // highest volume among -3%..-22%
  assert.ok(snap.validity.bluechip.validUntil > snap.validity.momentum.validUntil);

  const pos = calculateCryptoPosition({
    amountUsd: 50,
    sizingMode: "risk",
    entryUsd: 100,
    tp2Usd: 112,
    slUsd: 95,
  });
  assert.equal(pos.quantity, 10); // $50 / ($100-$95) = 10 coins
  assert.equal(pos.estLossSlUsd, 50);
  assert.equal(pos.estProfitTp2Usd, 120);
});
