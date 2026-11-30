export type ParsedPortfolioHolding = {
  kode: string;
  harga_beli: number;
  lot: number;
};

export type PortfolioCsvParseResult = {
  items: ParsedPortfolioHolding[];
  errors: string[];
};

export function parseIndonesianNumber(raw: string): number {
  const cleaned = raw
    .trim()
    .replace(/^rp\.?\s*/i, "")
    .replace(/\s+/g, "");
  if (!cleaned) return NaN;

  // Handle Indonesian thousand-separator style like "2.694", "9.500", or "12.500,5"
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    return Number(cleaned.replace(/\./g, "").replace(",", "."));
  }
  // Handle comma thousand separators like "9,500" or "9,500.5"
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    return Number(cleaned.replace(/,/g, ""));
  }
  // Single decimal comma like "372,55"
  if (/^\d+,\d+$/.test(cleaned)) {
    return Number(cleaned.replace(",", "."));
  }
  return Number(cleaned);
}

/**
 * Parses CSV or semicolon-separated text into validated IDX portfolio holdings.
 * Supports optional header rows and columns: KODE, HARGA_BELI, LOT (or exported Investara CSV format).
 */
export function parsePortfolioCsv(text: string, maxItems = 200): PortfolioCsvParseResult {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const items: ParsedPortfolioHolding[] = [];
  const errors: string[] = [];

  if (lines.length === 0) {
    return { items, errors: ["File atau teks CSV kosong."] };
  }

  let kodeIdx = 0;
  let hargaIdx = 1;
  let lotIdx = 2;
  let startLine = 0;

  const splitRow = (line: string) => {
    const delimiter = line.includes(";") ? ";" : line.includes("\t") ? "\t" : ",";
    return line.split(delimiter).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"'));
  };

  const firstCols = splitRow(lines[0]).map((c) => c.toLowerCase());
  const looksLikeHeader = firstCols.some((c) =>
    ["kode", "ticker", "emiten", "symbol", "saham"].includes(c)
  );

  if (looksLikeHeader) {
    startLine = 1;
    const foundKode = firstCols.findIndex((c) => ["kode", "ticker", "emiten", "symbol", "saham"].includes(c));
    const foundHarga = firstCols.findIndex((c) =>
      c.includes("harga beli") || c === "harga_beli" || c === "avg" || c === "average" || c === "harga"
    );
    const foundLot = firstCols.findIndex((c) => c === "lot" || c.includes("jumlah lot"));

    if (foundKode >= 0) kodeIdx = foundKode;
    if (foundHarga >= 0) hargaIdx = foundHarga;
    if (foundLot >= 0) lotIdx = foundLot;
  }

  for (let i = startLine; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 3) {
      errors.push(`Baris ${i + 1}: format kurang dari 3 kolom (Kode, Harga Beli, Lot).`);
      continue;
    }

    const kode = (cols[kodeIdx] ?? "").trim().toUpperCase();
    const harga_beli = parseIndonesianNumber(cols[hargaIdx] ?? "");
    const lot = parseIndonesianNumber(cols[lotIdx] ?? "");

    if (!/^[A-Z0-9]{4}$/.test(kode)) {
      errors.push(`Baris ${i + 1}: kode saham "${kode || "-"}" harus 4 karakter.`);
      continue;
    }
    if (!Number.isFinite(harga_beli) || harga_beli <= 0 || harga_beli > 1e9) {
      errors.push(`Baris ${i + 1} (${kode}): harga beli tidak valid.`);
      continue;
    }
    if (!Number.isFinite(lot) || lot <= 0 || lot > 1e9) {
      errors.push(`Baris ${i + 1} (${kode}): jumlah lot tidak valid.`);
      continue;
    }

    if (items.length >= maxItems) {
      errors.push(`Maksimal ${maxItems} baris per impor. Sisa baris dilewati.`);
      break;
    }

    items.push({ kode, harga_beli, lot });
  }

  return { items, errors };
}
