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

/** Número corto para ejes: 8.300.000.000 → "8,3 mil M" / "8.3B". */
export function formatAxis(v: unknown, locale: string): string {
  if (typeof v !== "number") return String(v ?? "∅");
  if (Math.abs(v) >= 1e6) return v.toLocaleString(locale, { notation: "compact", maximumFractionDigits: 1 });
  return v.toLocaleString(locale, { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 });
}

/** Cifra clave: completa hasta cientos de millones, y en palabras desde mil millones. */
export function formatKpi(v: unknown, locale: string): string {
  if (typeof v !== "number") return formatCell(v, locale);
  if (Math.abs(v) >= 1e9) return v.toLocaleString(locale, { notation: "compact", compactDisplay: "long", maximumFractionDigits: 1 });
  return v.toLocaleString(locale, { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 });
}

/** Fecha de un eje: "2026-01-01 00:00:00" según cómo se agrupó (mes → "ene 2026"). */
export function formatDateLabel(v: unknown, locale: string, grain?: string | null): string {
  const s = String(v ?? "∅");
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]00:00:00)?$/.exec(s);
  if (!m) return s;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (grain === "year") return m[1];
  if (grain === "month") return d.toLocaleDateString(locale, { month: "short", year: "numeric", timeZone: "UTC" });
  return d.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
