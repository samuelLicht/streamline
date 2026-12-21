import type { FlowNode } from "./api";
import { baseName, isConfigured } from "./flowModel";
import type { T } from "./i18n";

const SYM: Record<string, string> = { eq: "=", ne: "≠", gt: ">", ge: "≥", lt: "<", le: "≤", contains: "∋", is_null: "∅", not_null: "≠ ∅" };

/** Título y detalle corto que muestra cada nodo en el lienzo. */
export function nodeLabel(n: FlowNode, t: T, rows?: number, locale?: string): [string, string] {
  const title = t.node[n.type];
  if (!isConfigured(n)) return [title, t.notConfigured];
  switch (n.type) {
    case "read_file":
    {
      const file = n.sheet ? `${baseName(n.path)} · ${n.sheet}` : baseName(n.path);
      return [title, rows !== undefined ? `${file} · ${rows.toLocaleString(locale)}` : file];
    }
    case "select_columns":
      return [title, `${n.columns.length} ${t.detail.columnsCount}`];
    case "change_type":
      return [title, `${n.column} → ${t.types[n.to]}`];
    case "filter":
      return [title, n.op === "is_null" || n.op === "not_null" ? `${n.column} ${SYM[n.op]}` : `${n.column} ${SYM[n.op] ?? n.op} ${String(n.value)}`];
    case "remove_duplicates":
      return [title, n.columns.length ? `${t.detail.by} ${n.columns.join(", ")}` : t.detail.wholeRow];
    case "group_by":
      return [title, n.keys.length ? `${t.detail.by} ${n.keys.join(", ")}` : n.aggregates.map((a) => a.alias).join(", ")];
    case "sort":
      return [title, n.keys.map((k) => `${k.column} ${k.descending ? "↓" : "↑"}`).join(", ")];
    case "fill_nulls":
      return [title, n.strategy === "value" ? `${n.column} ← ${String(n.value)}` : `${n.column} · ${t.strategies[n.strategy].toLowerCase()}`];
    case "clean_text":
      return [title, `${n.column} · ${n.ops.length}`];
    case "formula":
      return [title, `${n.name} = ${n.expr}`];
    case "join":
      return [title, n.left_on === n.right_on ? `${t.detail.by} ${n.left_on}` : `${n.left_on} = ${n.right_on}`];
    case "union":
      return [title, t.detail.byName];
    case "export":
      return [title, n.path ? baseName(n.path) : t.exportFormats[n.format]];
  }
}
