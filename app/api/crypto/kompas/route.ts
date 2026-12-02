import { NextResponse, type NextRequest } from "next/server";
import { getCryptoUniverse, getLiveFearAndGreed } from "@/lib/crypto";
import { buildCryptoActionHubSnapshot } from "@/lib/cryptoActionHub";

export async function GET(request: NextRequest) {
  const force = request.nextUrl.searchParams.get("refresh") === "1";

  try {
    const [universeRes, fgRes] = await Promise.allSettled([
      getCryptoUniverse(force),
      getLiveFearAndGreed(),
    ]);

    if (universeRes.status !== "fulfilled" || !universeRes.value.items.length) {
      return NextResponse.json(
        { error: "Data pasar kripto Binance belum tersedia saat ini." },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { items, updatedAt } = universeRes.value;
    const fearGreed =
      fgRes.status === "fulfilled"
        ? fgRes.value
        : { value: null, sentiment: "Netral", observedAt: null, stale: true };

    const snapshot = buildCryptoActionHubSnapshot({
      items,
      fearGreed,
      updatedAt: updatedAt ?? Date.now(),
    });

    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyusun Kompas Kripto." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
