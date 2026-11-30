function escapeCsv(value: unknown): string {
  if (value == null) return "";
  const text = String(value);

  // Preserve leading zeros for phone/account numbers safely
  if (/^0\d+$/.test(text)) {
    return `="${text}"`;
  }

  // Safe phone numbers with country code (e.g. +919876543210)
  if (/^\+\d{10,15}$/.test(text)) {
    return `="${text}"`;
  }

  // Neutralize CSV / Formula Injection (CWE-1236)
  // If text starts with =, +, -, @, \t, or \r, prefix with a single quote '
  let safeText = text;
  if (/^[=+\-@\t\r]/.test(safeText)) {
    safeText = `'${safeText}`;
  }

  if (/[",\n\r]/.test(safeText)) return `"${safeText.replace(/"/g, '""')}"`;
  return safeText;
}

export function createCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers.map(escapeCsv).join(",")];
  for (const row of rows) lines.push(row.map(escapeCsv).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
