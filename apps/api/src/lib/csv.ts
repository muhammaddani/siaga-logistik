type Cell = string | number | null;

/** Teks yang diawali karakter ini dijalankan Excel sebagai rumus. */
const FORMULA = /^[=+\-@\t\r]/;

function cell(value: Cell): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value).replace('.', ',');
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** CSV untuk Excel berbahasa Indonesia: pemisah titik koma, desimal koma, dan penanda UTF-8. */
export const toCsv = (header: string[], body: Cell[][]): string =>
  `\uFEFF${[header, ...body].map((line) => line.map(cell).join(';')).join('\r\n')}\r\n`;
