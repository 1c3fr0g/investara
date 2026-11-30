"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import type { ListItem, ListResponse } from "@/lib/types";
import { compact, num, pct, rp } from "@/lib/format";
import { Card } from "./ui";
import { LoginButtons } from "./AuthButtons";
import { StarButton, useWatchlist } from "./Watchlist";
import { StockLogo } from "./StockLogo";
import { WatchlistActivity } from "./WatchlistActivity";

type WatchlistSortKey = "mcap" | "perubahan_pct" | "harga" | "per" | "pbv" | "yield_pct" | "roe" | "kode";

export function WatchlistPage() {
  const { status, data } = useSession();
  if (status === "loading") {
    return (
      <main className="screen-shell py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Memuat data watchlist...
      </main>
    );
  }
  if (status !== "authenticated") {
    return (
      <main className="screen-shell space-y-6 py-10">
        <h1 className="crystal-title">Watchlist Saham</h1>
        <Card className="p-6 sm:p-7 space-y-3">
          <h2 className="text-lg font-bold text-zinc-950 dark:text-zinc-100">Masuk untuk Memakai Watchlist</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Simpan saham pilihan Anda dengan tombol bintang (☆) dan pantau pergerakan harga serta performanya di sini.
          </p>
          <div className="pt-2">
            <LoginButtons callbackUrl="/watchlist" />
          </div>
        </Card>
      </main>
    );
  }
  return <WatchlistView key={data?.user?.id} />;
}

function WatchlistView() {
  const { list, ready, error: watchlistError, reload } = useWatchlist();
  const [items, setItems] = useState<ListItem[]>([]);
  const [updated, setUpdated] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [quoteError, setQuoteError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [queryFilter, setQueryFilter] = useState("");
  const [sortBy, setSortBy] = useState<WatchlistSortKey>("mcap");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const kodesKey = [...list].sort().join(",");

  useEffect(() => {
    if (!ready) return;
    if (!kodesKey) return;
    const controller = new AbortController();
    let pending = false;
    const load = () => {
      if (pending) return;
      pending = true;
      setBusy(true);
      const codes = kodesKey.split(",");
      const batches = [];
      for (let start = 0; start < codes.length; start += 300) {
        const query = new URLSearchParams({ kodes: codes.slice(start, start + 300).join(","), size: "300" });
        batches.push(fetch(`/api/saham?${query}`, { signal: controller.signal }).then(async (r): Promise<ListResponse> => {
          if (!r.ok) throw new Error("Harga belum tersedia.");
          return r.json();
        }));
      }
      Promise.all(batches)
        .then((results) => {
          if (controller.signal.aborted) return;
          setItems(results.flatMap(({ items }) => items).sort((a, b) => (b.mcap ?? 0) - (a.mcap ?? 0)));
          setUpdated(Math.min(...results.map(({ updatedAt }) => updatedAt)));
          setQuoteError(false);
        })
        .catch(() => { if (!controller.signal.aborted) setQuoteError(true); })
        .finally(() => {
          pending = false;
          if (!controller.signal.aborted) setBusy(false);
        });
    };
    load();
    const t = setInterval(() => !document.hidden && load(), 60_000);
    return () => {
      controller.abort();
      clearInterval(t);
    };
  }, [kodesKey, ready, retry]);

  const baseShown = useMemo(() => (list.length ? items.filter((i) => list.includes(i.kode)) : []), [items, list]);

  const shown = useMemo(() => {
    const q = queryFilter.trim().toLowerCase();
    const filtered = q
      ? baseShown.filter((s) => s.kode.toLowerCase().includes(q) || s.nama.toLowerCase().includes(q))
      : baseShown;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === "kode") return a.kode.localeCompare(b.kode) * dir;
      const av = a[sortBy];
      const bv = b[sortBy];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return (av - bv) * dir;
    });
  }, [baseShown, queryFilter, sortBy, sortDir]);

  const summary = useMemo(() => {
    const withChg = baseShown.filter((s) => typeof s.perubahan_pct === "number");
    const gainers = withChg.filter((s) => (s.perubahan_pct ?? 0) > 0).length;
    const losers = withChg.filter((s) => (s.perubahan_pct ?? 0) < 0).length;
    const sortedByChg = [...withChg].sort((a, b) => (b.perubahan_pct ?? 0) - (a.perubahan_pct ?? 0));
    const topGainer = sortedByChg[0] ?? null;
    const topLoser = sortedByChg.length > 1 ? sortedByChg[sortedByChg.length - 1] : null;
    const yields = baseShown.map((s) => s.yield_pct).filter((y): y is number => typeof y === "number" && y > 0);
    const avgYield = yields.length ? yields.reduce((a, b) => a + b, 0) / yields.length : null;
    return { gainers, losers, topGainer, topLoser, avgYield };
  }, [baseShown]);

  const toggleSort = (key: WatchlistSortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(key);
      setSortDir(key === "kode" || key === "per" || key === "pbv" ? "asc" : "desc");
    }
  };

  const sortArrow = (key: WatchlistSortKey) => (sortBy === key ? (sortDir === "asc" ? " ▲" : " ▼") : "");

  return (
    <main className="screen-shell space-y-8 screen-section">
      <div className="crystal-intro flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="crystal-title">Watchlist Saham</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {list.length} saham dipantau{updated && <> · diperbarui {new Date(updated).toLocaleTimeString("id-ID")}</>}{busy && " · memuat..."}
          </p>
        </div>
        {shown.length >= 2 && (
          <Link
            href={`/bandingkan?k=${shown.slice(0, 4).map((s) => s.kode).join(",")}`}
            className="rounded-xl bg-green-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-green-700 transition"
          >
            Bandingkan {Math.min(4, shown.length)} Teratas
          </Link>
        )}
      </div>

      {/* ── Watchlist Summary KPI Strip ── */}
      {baseShown.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Kinerja Hari Ini</div>
            <div className="mt-1.5 flex items-baseline gap-2 text-lg font-extrabold tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400">▲ {summary.gainers} Naik</span>
              <span className="text-zinc-300 dark:text-zinc-600">/</span>
              <span className="text-rose-600 dark:text-rose-400">▼ {summary.losers} Turun</span>
            </div>
          </Card>

          <Card className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Top Gainer Pantauan</div>
            {summary.topGainer ? (
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <Link href={`/saham/${summary.topGainer.kode}`} className="text-lg font-extrabold text-zinc-900 hover:underline dark:text-white">
                  {summary.topGainer.kode}
                </Link>
                <span className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  + {num(Math.max(0, summary.topGainer.perubahan_pct ?? 0), 2)}%
                </span>
              </div>
            ) : (
              <div className="mt-1.5 text-sm text-zinc-400">—</div>
            )}
          </Card>

          <Card className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Tekanan Terbesar</div>
            {summary.topLoser && (summary.topLoser.perubahan_pct ?? 0) < 0 ? (
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <Link href={`/saham/${summary.topLoser.kode}`} className="text-lg font-extrabold text-zinc-900 hover:underline dark:text-white">
                  {summary.topLoser.kode}
                </Link>
                <span className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">
                  {num(summary.topLoser.perubahan_pct ?? 0, 2)}%
                </span>
              </div>
            ) : (
              <div className="mt-1.5 text-sm text-emerald-600 dark:text-emerald-400 font-semibold">Semua zona hijau / datar</div>
            )}
          </Card>

          <Card className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Rata-rata Dividen Yield</div>
            <div className="mt-1.5 text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
              {summary.avgYield !== null ? pct(summary.avgYield) : "—"}
            </div>
          </Card>
        </div>
      )}

      {ready && list.length > 0 && <WatchlistActivity kodesKey={kodesKey} />}

      <Card className="overflow-hidden p-0 shadow-xs">
        {watchlistError ? (
          <div className="flex flex-wrap items-center gap-3 p-5 text-sm">
            <p role="alert">Watchlist gagal dimuat.</p>
            <button type="button" onClick={() => void reload()} className="control-button ios-glass-pill rounded-xl font-semibold">Coba lagi</button>
          </div>
        ) : !ready ? (
          <p className="p-12 text-center text-sm text-zinc-500 dark:text-zinc-400">Memuat watchlist...</p>
        ) : list.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100 text-base">Watchlist Anda masih kosong.</p>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Klik tanda ☆ di <Link href="/" className="font-semibold text-green-700 underline dark:text-green-400">daftar saham</Link> atau halaman detail untuk menambahkan.
            </p>
          </div>
        ) : (
          <>
          {/* Filter & Quick Sort Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800">
            <input
              type="search"
              value={queryFilter}
              onChange={(e) => setQueryFilter(e.target.value)}
              placeholder="Cari kode atau nama emiten di watchlist..."
              aria-label="Cari saham di watchlist"
              className="w-full max-w-xs rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-green-500 focus:outline-hidden dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-zinc-400 font-semibold">Urutkan:</span>
              {(
                [
                  { id: "mcap", label: "Market Cap" },
                  { id: "perubahan_pct", label: "% Hari Ini" },
                  { id: "yield_pct", label: "Div Yield" },
                  { id: "per", label: "PER Termurah" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleSort(opt.id)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    sortBy === opt.id
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                      : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                  }`}
                >
                  {opt.label}{sortArrow(opt.id)}
                </button>
              ))}
            </div>
          </div>

          {quoteError && (
            <div className="flex flex-wrap items-center gap-3 p-4 text-sm">
              <p role="alert">Harga terbaru gagal dimuat.</p>
              <button type="button" onClick={() => setRetry((value) => value + 1)} className="control-button ios-glass-pill rounded-xl font-semibold">Coba lagi</button>
            </div>
          )}
          {shown.length === 0 && !quoteError && (
            <p role="status" className="p-4 text-sm">
              {queryFilter.trim()
                ? `Tidak ada saham watchlist yang cocok dengan "${queryFilter.trim()}".`
                : busy || updated === null
                ? "Memuat harga saham…"
                : "Harga saham pantauan belum tersedia."}
            </p>
          )}
          <div className="table-scroll">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/80 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-400">
                  <th className="whitespace-nowrap px-4 py-3.5 text-left" aria-label="Favorit" />
                  <th className="whitespace-nowrap px-4 py-3.5 text-left">
                    <button type="button" onClick={() => toggleSort("kode")} className="hover:text-zinc-900 dark:hover:text-white">
                      Kode{sortArrow("kode")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-left">Nama Perusahaan</th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-right">
                    <button type="button" onClick={() => toggleSort("harga")} className="hover:text-zinc-900 dark:hover:text-white">
                      Harga{sortArrow("harga")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-right">
                    <button type="button" onClick={() => toggleSort("perubahan_pct")} className="hover:text-zinc-900 dark:hover:text-white">
                      Perubahan{sortArrow("perubahan_pct")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-right">
                    <button type="button" onClick={() => toggleSort("per")} className="hover:text-zinc-900 dark:hover:text-white">
                      PER{sortArrow("per")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-right">
                    <button type="button" onClick={() => toggleSort("pbv")} className="hover:text-zinc-900 dark:hover:text-white">
                      PBV{sortArrow("pbv")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-right">
                    <button type="button" onClick={() => toggleSort("yield_pct")} className="hover:text-zinc-900 dark:hover:text-white">
                      Yield{sortArrow("yield_pct")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-right">
                    <button type="button" onClick={() => toggleSort("roe")} className="hover:text-zinc-900 dark:hover:text-white">
                      ROE{sortArrow("roe")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-right">
                    <button type="button" onClick={() => toggleSort("mcap")} className="hover:text-zinc-900 dark:hover:text-white">
                      Market Cap{sortArrow("mcap")}
                    </button>
                  </th>
                  <th className="whitespace-nowrap px-4 py-3.5 text-center">Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {shown.map((s) => (
                  <tr key={s.kode} className="transition-colors hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40">
                    <td className="py-3.5 pl-4 pr-1 text-center"><StarButton kode={s.kode} /></td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <StockLogo kode={s.kode} size="sm" />
                        <Link href={`/saham/${s.kode}`} className="font-bold text-green-700 hover:underline dark:text-green-400 text-sm">
                          {s.kode}
                        </Link>
                      </div>
                    </td>
                    <td className="max-w-[220px] truncate px-4 py-3.5 font-medium text-zinc-900 dark:text-zinc-100">{s.nama}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">{rp(s.harga)}</td>
                    <td className={`whitespace-nowrap px-4 py-3.5 text-right font-bold tabular-nums ${(s.perubahan_pct ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                      {s.perubahan_pct === null ? "-" : `${(s.perubahan_pct ?? 0) >= 0 ? "▲" : "▼"} ${num(Math.abs(s.perubahan_pct), 2)}%`}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-zinc-600 dark:text-zinc-400">{s.per === null ? "-" : `${num(s.per, 1)}x`}</td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-zinc-600 dark:text-zinc-400">{s.pbv === null ? "-" : `${num(s.pbv, 2)}x`}</td>
                    <td className="px-4 py-3.5 text-right tabular-nums font-bold text-emerald-600 dark:text-emerald-400">{pct(s.yield_pct)}</td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-zinc-600 dark:text-zinc-400">{pct(s.roe, 1)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums font-medium text-zinc-600 dark:text-zinc-400">{compact(s.mcap)}</td>
                    <td className="px-3 py-3.5 text-center">
                      <Link
                        href={`/alerts?kode=${s.kode}#alert-harga-baru`}
                        title={`Buat alert harga untuk ${s.kode}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-xs hover:border-amber-400 hover:bg-amber-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-amber-950/40 transition"
                      >
                        🔔
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>
    </main>
  );
}
