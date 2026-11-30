/**
 * Robust RFC 4180 compliant CSV parser.
 * Handles quoted fields with commas, double-quote escaping, newlines inside cells, and UTF-8 BOM.
 */
export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  // Strip UTF-8 BOM if present
  const clean = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    const nextChar = clean[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentCell += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ",") {
        currentRow.push(cleanCell(currentCell));
        currentCell = "";
      } else if (char === "\r") {
        if (nextChar === "\n") i++; // skip \r\n
        currentRow.push(cleanCell(currentCell));
        currentCell = "";
        if (currentRow.some((c) => c.trim().length > 0)) lines.push(currentRow);
        currentRow = [];
      } else if (char === "\n") {
        currentRow.push(cleanCell(currentCell));
        currentCell = "";
        if (currentRow.some((c) => c.trim().length > 0)) lines.push(currentRow);
        currentRow = [];
      } else {
        currentCell += char;
      }
    }
  }

  // Push final cell/row
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(cleanCell(currentCell));
    if (currentRow.some((c) => c.trim().length > 0)) lines.push(currentRow);
  }

  if (lines.length === 0) return { headers: [], rows: [] };

  const rawHeaders = lines[0].map((h) => h.trim());
  const rows: Record<string, string>[] = [];

  for (let r = 1; r < lines.length; r++) {
    const rowObj: Record<string, string> = {};
    const rowValues = lines[r];
    for (let c = 0; c < rawHeaders.length; c++) {
      const header = rawHeaders[c];
      if (header) {
        rowObj[header] = rowValues[c] ?? "";
      }
    }
    rows.push(rowObj);
  }

  return { headers: rawHeaders, rows };
}

function cleanCell(cell: string): string {
  let val = cell.trim();
  // Strip formula prefix if exported with ="0123"
  if (val.startsWith('="') && val.endsWith('"')) {
    val = val.slice(2, -1);
  }
  return val;
}
