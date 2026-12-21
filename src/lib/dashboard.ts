import type { ChartKind, ChartSpec, Column, DashFilter, FilterValue, Grain } from "./api";
import { isNumericType } from "./format";
import type { T } from "./i18n";

/** Ancho de una tarjeta en la cuadrícula de 4 columnas del tablero. */
export type Size = 1 | 2 | 4;
export interface DashChart extends ChartSpec { size: Size }
export interface Dashboard { charts: DashChart[]; filters: DashFilter[] }

export const CHART_KINDS: ChartKind[] = ["bar", "line", "scatter", "histogram", "kpi", "table"];
export const emptyDashboard = (): Dashboard => ({ charts: [], filters: [] });

const isDate = (t: string) => /^(DATE|TIMESTAMP)/i.test(t);
const isText = (t: string) => /^VARCHAR/i.test(t);

let counter = 0;
export function newChartId(d: Dashboard): string {
  const used = new Set(d.charts.map((c) => c.id));
  let id: string;
  do { id = `grafico_${++counter}`; } while (used.has(id));
  return id;
}

/** Un gráfico nuevo con columnas razonables según el tipo, para no empezar en blanco. */
export function suggestChart(kind: ChartKind, node: string, cols: Column[], id: string): DashChart {
  const text = cols.find((c) => isText(c.data_type))?.name ?? null;
  const date = cols.find((c) => isDate(c.data_type))?.name ?? null;
  const nums = cols.filter((c) => isNumericType(c.data_type)).map((c) => c.name);
  const num = nums[nums.length - 1] ?? null;
  const base = { id, kind, node, title: "", agg: "count" as const, size: 2 as Size };
  switch (kind) {
    case "bar": return { ...base, x: text, y: num, agg: num ? "sum" : "count" };
    case "line": return { ...base, x: date ?? nums[0] ?? null, y: num, agg: num ? "sum" : "count", grain: date ? "month" : null };
    case "scatter": return { ...base, x: nums[0] ?? null, y: nums[1] ?? num };
    case "histogram": return { ...base, y: num, bins: 20 };
    case "kpi": return { ...base, y: num, agg: num ? "sum" : "count", size: 1 };
    case "table": return { ...base, x: text, y: num, agg: num ? "sum" : "count" };
  }
}

/** ¿Tiene el gráfico lo mínimo para pedir datos? Igual que las reglas del motor. */
export function chartReady(c: ChartSpec): boolean {
  const needsY = c.agg !== "count";
  switch (c.kind) {
    case "bar": case "line": return !!c.x && (!needsY || !!c.y);
    case "scatter": return !!c.x && !!c.y;
    case "histogram": return !!c.y;
    case "kpi": case "table": return !needsY || !!c.y;
  }
}

/**
 * Agrega o quita un valor del filtro de una columna (clic en una barra).
 * Tocar el mismo valor otra vez lo quita; si la columna queda sin valores, el filtro desaparece.
 */
export function toggleFilter(filters: DashFilter[], column: string, value: FilterValue, from: string, grain?: Grain | null): DashFilter[] {
  const i = filters.findIndex((f) => f.column === column && (f.grain ?? null) === (grain ?? null));
  if (i < 0) return [...filters, { column, values: [value], grain: grain ?? null, from_chart: from }];
  const f = filters[i];
  const has = f.values.some((v) => v === value);
  const values = has ? f.values.filter((v) => v !== value) : [...f.values, value];
  if (!values.length) return filters.filter((_, j) => j !== i);
  return filters.map((x, j) => (j === i ? { ...x, values, from_chart: from } : x));
}

/** Mueve un gráfico un lugar antes (-1) o después (+1). */
export function moveChart(d: Dashboard, id: string, step: -1 | 1): Dashboard {
  const i = d.charts.findIndex((c) => c.id === id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= d.charts.length) return d;
  const charts = [...d.charts];
  [charts[i], charts[j]] = [charts[j], charts[i]];
  return { ...d, charts };
}

/** Quita los gráficos y filtros de nodos que ya no existen. */
export function pruneDashboard(d: Dashboard, nodeIds: Set<string>): Dashboard {
  const charts = d.charts.filter((c) => nodeIds.has(c.node));
  const ids = new Set(charts.map((c) => c.id));
  const filters = d.filters.map((f) => (f.from_chart && !ids.has(f.from_chart) ? { ...f, from_chart: null } : f));
  return charts.length === d.charts.length && filters.every((f, i) => f === d.filters[i]) ? d : { charts, filters };
}

/** Tablero de ejemplo para los datos de demo: ventas de 2026 por ciudad, categoría y mes. */
export function demoDashboard(node: string): Dashboard {
  const c = (id: string, kind: ChartKind, size: Size, extra: Partial<DashChart>): DashChart =>
    ({ id, kind, node, title: "", agg: "sum", x: null, y: "total", size, ...extra });
  return {
    charts: [
      c("demo_total", "kpi", 1, {}),
      c("demo_pedidos", "kpi", 1, { agg: "count", y: null }),
      c("demo_ciudad", "bar", 2, { x: "ciudad" }),
      c("demo_mes", "line", 2, { x: "fecha", grain: "month" }),
      c("demo_categoria", "bar", 2, { x: "categoria" }),
      c("demo_histograma", "histogram", 2, { agg: "count", bins: 20 }),
      c("demo_tabla", "table", 4, { x: "categoria", agg: "avg" }),
    ],
    filters: [],
  };
}

/** Título por defecto: "Suma de total por ciudad". */
export function chartTitle(c: DashChart, t: T): string {
  if (c.title.trim()) return c.title;
  const what = c.agg === "count" ? t.dash.rowsCount : `${t.aggs[c.agg]} ${t.dash.of} ${c.y ?? "…"}`;
  switch (c.kind) {
    case "bar": case "table": return c.x ? `${what} ${t.detail.by} ${c.x}` : what;
    case "line": return `${what} ${t.detail.by} ${c.x ?? "…"}`;
    case "scatter": return `${c.y ?? "…"} ${t.dash.vs} ${c.x ?? "…"}`;
    case "histogram": return `${t.dash.distribution} ${c.y ?? "…"}`;
    case "kpi": return what;
  }
}

