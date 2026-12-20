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
export interface Source { table: string; path: string; format: "csv" | "parquet" | "json"; rows: number; columns: Column[]; millis: number }
export interface Loaded { source: Source; profile: Profile }
export interface Demo { loaded: Loaded; generate_millis: number }

export type TargetType = "text" | "integer" | "decimal" | "date" | "timestamp" | "boolean";
export type NodeKind =
  | { type: "read_file"; path: string; format: "csv" | "parquet" | "json"; source?: string | null }
  | { type: "change_type"; column: string; to: TargetType; format?: string | null }
  | { type: "select_columns"; columns: { name: string; rename?: string | null }[] }
  | { type: "filter"; column: string; op: string; value?: unknown }
  | { type: "remove_duplicates"; columns: string[] }
  | { type: "group_by"; keys: string[]; aggregates: { func: string; column?: string | null; alias: string }[] }
  | { type: "sort"; keys: { column: string; descending: boolean }[] };

export type FlowNode = { id: string } & NodeKind;
export interface Flow { nodes: FlowNode[]; edges: { from: string; to: string }[] }

export const inTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const api = {
  engineInfo: () => invoke<EngineInfo>("engine_info"),
  sourceLoad: (path: string) => invoke<Loaded>("source_load", { path }),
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
};
