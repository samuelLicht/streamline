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
      return [title, rows !== undefined ? `${baseName(n.path)} · ${rows.toLocaleString(locale)}` : baseName(n.path)];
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
  }
}
