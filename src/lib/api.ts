import { invoke } from "@tauri-apps/api/core";

export interface Column { name: string; data_type: string }
export interface Page { columns: Column[]; rows: unknown[][]; offset: number }
export interface Timed<T> { data: T; millis: number }
export interface EngineInfo { duckdb: string; app: string; memory_limit_mb: number }
export interface TablePage { page: Page; total: number }
export type Level = "ok" | "warn" | "bad";
export type IssueKind = "nulls" | "duplicates" | "numbers_as_text" | "dates_as_text" | "extra_spaces" | "single_value";
export interface Issue { kind: IssueKind; level: Level; count: number; sampled: boolean; fix: NodeKind | null }
export interface ColumnProfile { name: string; data_type: string; nulls: number; distinct_approx: number; min: string | null; max: string | null; level: Level; issues: Issue[] }
export interface Profile { rows: number; duplicate_rows: number; columns: ColumnProfile[]; millis: number }
export type FileFormat = "csv" | "parquet" | "json" | "excel";
export interface Source { table: string; path: string; format: FileFormat; rows: number; columns: Column[]; millis: number; sheets?: string[]; sheet?: string | null }
export interface Loaded { source: Source; profile: Profile }
export interface Demo { loaded: Loaded; generate_millis: number }

export type TargetType = "text" | "integer" | "decimal" | "date" | "timestamp" | "boolean";
export type FillStrategy = "value" | "mean" | "median" | "most_common" | "drop_rows";
export type TextOp = "trim" | "collapse_spaces" | "lower" | "upper" | "title" | "remove_accents" | "empty_to_null";
export type JoinKind = "inner" | "left" | "full";
export type ExportFormat = "csv" | "parquet" | "json" | "excel";
export type NodeKind =
  | { type: "read_file"; path: string; format: FileFormat; source?: string | null; sheet?: string | null }
  | { type: "change_type"; column: string; to: TargetType; format?: string | null }
  | { type: "select_columns"; columns: { name: string; rename?: string | null }[] }
  | { type: "filter"; column: string; op: string; value?: unknown }
  | { type: "remove_duplicates"; columns: string[] }
  | { type: "group_by"; keys: string[]; aggregates: { func: string; column?: string | null; alias: string }[] }
  | { type: "sort"; keys: { column: string; descending: boolean }[] }
  | { type: "fill_nulls"; column: string; strategy: FillStrategy; value?: unknown }
  | { type: "clean_text"; column: string; ops: TextOp[] }
  | { type: "formula"; name: string; expr: string; replace: boolean }
  | { type: "join"; kind: JoinKind; left_on: string; right_on: string }
  | { type: "union" }
  | { type: "export"; path: string; format: ExportFormat };

export type FlowNode = { id: string } & NodeKind;
export type Port = "left" | "right";
export interface FlowEdge { from: string; to: string; port?: Port | null }
export interface Flow { nodes: FlowNode[]; edges: FlowEdge[] }
export interface Exported { path: string; rows: number; millis: number }
export interface FormulaError { code: string; detail: string; start: number; end: number }
export interface FormulaCheck { sql: string | null; error: FormulaError | null }
export type ChartKind = "bar" | "line" | "scatter" | "histogram" | "kpi" | "table";
export type Grain = "day" | "week" | "month" | "year";
export type AggName = "count" | "sum" | "avg" | "min" | "max";
export interface ChartSpec {
  id: string; kind: ChartKind; node: string; title: string;
  x?: string | null; y?: string | null; agg: AggName;
  grain?: Grain | null; bins?: number | null; limit?: number | null;
}
export type FilterValue = string | number | boolean | null;
export interface DashFilter { column: string; values: FilterValue[]; grain?: Grain | null; from_chart?: string | null }
export interface UpdateInfo { current: string; latest: string; available: boolean; notes: string; asset: string | null; tag: string }
export interface FunctionInfo { es: string; en: string; min_args: number; max_args: number; signature_es: string; signature_en: string }

export const inTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const api = {
  engineInfo: () => invoke<EngineInfo>("engine_info"),
  sourceLoad: (path: string, sheet?: string | null) => invoke<Loaded>("source_load", { path, sheet: sheet ?? null }),
  sourceProfile: (table: string) => invoke<Profile>("source_profile", { table }),
  demoGenerate: (rows: number) => invoke<Demo>("demo_generate", { rows }),
  demoFlow: (path: string, table: string) => invoke<Flow>("demo_flow", { path, table }),
  flowSql: (flow: Flow, target: string) => invoke<string>("flow_sql", { flow, target }),
  flowPage: (flow: Flow, target: string, offset: number, limit: number) =>
    invoke<Timed<Page>>("flow_page", { flow, target, offset, limit }),
  flowColumns: (flow: Flow, target: string) => invoke<Column[]>("flow_columns", { flow, target }),
  flowCount: (flow: Flow, target: string) => invoke<Timed<number>>("flow_count", { flow, target }),
  tablePage: (table: string, offset: number, limit: number) => invoke<Timed<TablePage>>("table_page", { table, offset, limit }),
  saveTextFile: (path: string, contents: string) => invoke<void>("save_text_file", { path, contents }),
  flowExport: (flow: Flow, target: string) => invoke<Exported>("flow_export", { flow, target }),
  formulaCheck: (expr: string, columns: string[]) => invoke<FormulaCheck>("formula_check", { expr, columns }),
  formulaFunctions: () => invoke<FunctionInfo[]>("formula_functions"),
  flowFileOpen: (path: string) => invoke<string>("flow_file_open", { path }),
  updateCheck: () => invoke<UpdateInfo>("update_check"),
  updateInstall: (tag: string, asset: string) => invoke<void>("update_install", { tag, asset }),
  chartData: (flow: Flow, spec: ChartSpec, filters: DashFilter[]) => invoke<Timed<Page>>("chart_data", { flow, spec, filters }),
};
