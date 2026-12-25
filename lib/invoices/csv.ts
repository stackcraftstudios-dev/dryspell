/**
 * Safe CSV parser + Google Sheets URL conversion helpers (M4).
 */

export function parseCsv(raw: string): { headers: string[]; rows: string[][] } {
  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentCell.trim());
      currentCell = "";
    } else if (ch === "\r" && next === "\n") {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) lines.push(currentRow);
      currentRow = [];
      currentCell = "";
      i += 1;
    } else if (ch === "\n" || ch === "\r") {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) lines.push(currentRow);
      currentRow = [];
      currentCell = "";
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c.length > 0)) lines.push(currentRow);

  const headers = lines[0] ?? [];
  const rows = lines.slice(1);
  return { headers, rows };
}

/**
 * Converts a Google Sheets URL into a CSV export URL when possible.
 * Returns null if the URL is not a valid Google Sheets URL.
 */
export function toGoogleSheetCsvUrl(inputUrl: string): { spreadsheetId: string; csvUrl: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(inputUrl.trim());
  } catch {
    return null;
  }

  if (parsed.hostname !== "docs.google.com") return null;
  const match = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
  if (!match?.[1]) return null;

  const spreadsheetId = match[1];
  const gid = parsed.searchParams.get("gid") ?? "0";
  const csvUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${encodeURIComponent(gid)}`;
  return { spreadsheetId, csvUrl };
}

export function parseAmountToCents(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  if (!cleaned) return null;
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export function normalizeIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}
