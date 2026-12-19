const NUMERIC = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|FLOAT|DOUBLE|DECIMAL)/i;

export const isNumericType = (t: string): boolean => NUMERIC.test(t);

export function formatCell(v: unknown, locale: string): string {
  if (v === null || v === undefined) return "∅";
  if (typeof v === "number") {
    // Enteros cortos (años, códigos) sin separador de miles.
    if (Number.isInteger(v) && Math.abs(v) < 10000) return String(v);
    return v.toLocaleString(locale, { maximumFractionDigits: 2 });
  }
  if (typeof v === "boolean") return v ? "✓" : "✗";
  return String(v);
}

export function formatMs(ms: number, locale: string): string {
  if (ms < 1000) return `${ms.toLocaleString(locale, { maximumFractionDigits: ms < 10 ? 1 : 0 })} ms`;
  return `${(ms / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} s`;
}
