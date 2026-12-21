import type { Dict } from "./i18n";

// Traduce los errores del motor a frases que entiende alguien que no programa.
// El texto original queda disponible para quien quiera ver el detalle.
export function friendlyError(raw: string, t: Dict): string {
  if (/la fórmula tiene un error/.test(raw)) return t.errors.formula;
  const bad = /está mal configurado: (.+)$/.exec(raw);
  if (bad) return bad[1].charAt(0).toUpperCase() + bad[1].slice(1) + ".";
  const col = /column "([^"]+)" not found/i.exec(raw);
  if (col) return t.errors.missingColumn.replace("{col}", col[1]);
  if (/Conversion Error|Could not convert/i.test(raw)) return t.errors.conversion;
  if (/Out of Memory/i.test(raw)) return t.errors.memory;
  if (/No files found|Cannot open file|IO Error/i.test(raw)) return t.errors.file;
  return raw.replace(/^error del motor: /, "");
}
