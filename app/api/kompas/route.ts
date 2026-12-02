import { NextResponse, type NextRequest } from "next/server";
import YahooFinance from "yahoo-finance2";
import { buildActionHubSnapshot, extractKompasSignalsToRecord, type ActionHubIhsg } from "@/lib/actionHub";
import {
  evaluateKompasSignals,
  getKompasTrackRecord,
  recordKompasSignals,
  toWibIsoDate,
  type KompasTrackRecordSummary,
} from "@/lib/db";
import { getMacroData } from "@/lib/macro";
import { evaluateMacroRegime } from "@/lib/macroRegime";
import { getUniverse } from "@/lib/market";
import { getDynamicNewsCatalysts } from "@/lib/sentimentScanner";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

async function fetchIhsgSnapshot(): Promise<ActionHubIhsg> {
  try {
    const q = (await yf.quote("^JKSE", {}, { validateResult: false })) as unknown as {
      regularMarketPrice?: number;
      regularMarketChange?: number;
      regularMarketChangePercent?: number;
      regularMarketTime?: Date | number;
    };
    return {
      harga: typeof q?.regularMarketPrice === "number" ? q.regularMarketPrice : null,
      perubahan: typeof q?.regularMarketChange === "number" ? q.regularMarketChange : null,
      perubahan_pct: typeof q?.regularMarketChangePercent === "number" ? q.regularMarketChangePercent : null,
      waktu: q?.regularMarketTime ? new Date(q.regularMarketTime).getTime() : null,
    };
  } catch {
    return { harga: null, perubahan: null, perubahan_pct: null, waktu: null };
  }
}

export async function GET(request: NextRequest) {
  const force = request.nextUrl.searchParams.get("refresh") === "1";

  try {
    const [universeRes, macroRes, newsRes, ihsgRes] = await Promise.allSettled([
      getUniverse(force),
      getMacroData(force),
      getDynamicNewsCatalysts(force),
      fetchIhsgSnapshot(),
    ]);

    if (universeRes.status !== "fulfilled" || !universeRes.value.items.length) {
      return NextResponse.json(
        { error: "Data pasar saham belum tersedia saat ini. Silakan coba lagi sebentar." },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { items, updatedAt } = universeRes.value;
    const macroIndicators = macroRes.status === "fulfilled" ? macroRes.value.indicators : [];
    const macro = evaluateMacroRegime(macroIndicators);
    const newsPicks = newsRes.status === "fulfilled" ? newsRes.value.picks : [];
    const ihsg: ActionHubIhsg =
      ihsgRes.status === "fulfilled"
        ? ihsgRes.value
        : { harga: null, perubahan: null, perubahan_pct: null, waktu: null };

    const snapshot = buildActionHubSnapshot({
      items,
      ihsg,
      macro,
      newsPicks,
      updatedAt,
    });

    // Record today's top recommendations & evaluate active signals against live prices (best-effort)
    let trackRecord: KompasTrackRecordSummary | null = null;
    try {
      const now = Date.now();
      const todayWib = toWibIsoDate(updatedAt || now);
      const signals = extractKompasSignalsToRecord(snapshot);
      await recordKompasSignals(todayWib, signals, now);
      const priceMap = new Map<string, number>();
      for (const item of items) {
        if (item.harga != null && Number.isFinite(item.harga) && item.harga > 0) {
          priceMap.set(item.kode, item.harga);
        }
      }
      await evaluateKompasSignals(priceMap, now);
      trackRecord = await getKompasTrackRecord(16);
    } catch {
      trackRecord = null;
    }

    return NextResponse.json(
      { ...snapshot, trackRecord },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyusun Kompas Saham." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
