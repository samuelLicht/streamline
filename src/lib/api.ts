import { invoke } from "@tauri-apps/api/core";

export interface Column { name: string; data_type: string }
export interface Page { columns: Column[]; rows: unknown[][]; offset: number }
export interface Timed<T> { data: T; millis: number }
export interface EngineInfo { duckdb: string; app: string; memory_limit_mb: number }
export interface Generated { path: string; rows: number; millis: number; megabytes: number }
export interface TablePage { page: Page; total: number }

export type NodeKind =
  | { type: "read_file"; path: string; format: "csv" | "parquet" | "json" }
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
  demoGenerate: (rows: number) => invoke<Generated>("demo_generate", { rows }),
  demoFlow: (path: string) => invoke<Flow>("demo_flow", { path }),
  flowSql: (flow: Flow, target: string) => invoke<string>("flow_sql", { flow, target }),
  flowPage: (flow: Flow, target: string, offset: number, limit: number) =>
    invoke<Timed<Page>>("flow_page", { flow, target, offset, limit }),
  tablePage: (offset: number, limit: number) => invoke<Timed<TablePage>>("table_page", { offset, limit }),
  saveTextFile: (path: string, contents: string) => invoke<void>("save_text_file", { path, contents }),
};
