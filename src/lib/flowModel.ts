import type { Flow, FlowNode, NodeKind } from "./api";

export type NodeType = NodeKind["type"];
export type Cat = "in" | "clean" | "tx" | "out";
export interface Pos { x: number; y: number }

/** Nodos disponibles en esta fase, en el orden de la paleta. */
export const PALETTE: { cat: Cat; types: NodeType[] }[] = [
  { cat: "in", types: ["read_file"] },
  { cat: "clean", types: ["select_columns", "change_type", "filter", "remove_duplicates"] },
  { cat: "tx", types: ["group_by", "sort"] },
];

export const catOf = (t: NodeType): Cat =>
  t === "read_file" ? "in" : t === "group_by" || t === "sort" ? "tx" : "clean";

export function defaultKind(t: NodeType): NodeKind {
  switch (t) {
    case "read_file": return { type: "read_file", path: "", format: "csv", source: null };
    case "select_columns": return { type: "select_columns", columns: [] };
    case "change_type": return { type: "change_type", column: "", to: "decimal", format: null };
    case "filter": return { type: "filter", column: "", op: "eq", value: "" };
    case "remove_duplicates": return { type: "remove_duplicates", columns: [] };
    case "group_by": return { type: "group_by", keys: [], aggregates: [{ func: "count", column: null, alias: "filas" }] };
    case "sort": return { type: "sort", keys: [] };
  }
}

/** ¿El nodo tiene lo mínimo para correr? Igual que las reglas del motor. */
export function isConfigured(n: NodeKind): boolean {
  switch (n.type) {
    case "read_file": return !!n.path && !!n.source;
    case "select_columns": return n.columns.length > 0;
    case "change_type": return !!n.column;
    case "filter": return !!n.column && (n.op === "is_null" || n.op === "not_null" || (n.value !== "" && n.value !== null && n.value !== undefined));
    case "remove_duplicates": return true;
    case "group_by": return n.aggregates.length > 0 && n.aggregates.every((a) => a.func === "count" || !!a.column);
    case "sort": return n.keys.length > 0 && n.keys.every((k) => !!k.column);
  }
}

let counter = 0;
export function newId(t: NodeType, flow: Flow): string {
  const used = new Set(flow.nodes.map((n) => n.id));
  let id: string;
  do { id = `${t}_${++counter}`; } while (used.has(id));
  return id;
}

export const inputOf = (flow: Flow, id: string): string | null => flow.edges.find((e) => e.to === id)?.from ?? null;

/** El nodo y todo lo que depende de él. */
export function descendants(flow: Flow, id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of flow.edges) if (out.has(e.from) && !out.has(e.to)) { out.add(e.to); grew = true; }
  }
  return out;
}

/** Conecta `from` → `to`. Cada nodo tiene una sola entrada y no se permiten ciclos. */
export function connect(flow: Flow, from: string, to: string): Flow {
  if (from === to) return flow;
  const target = flow.nodes.find((n) => n.id === to);
  if (!target || target.type === "read_file") return flow;
  if (descendants(flow, to).has(from)) return flow;
  return { ...flow, edges: [...flow.edges.filter((e) => e.to !== to), { from, to }] };
}

export function addNode(flow: Flow, t: NodeType, after: string | null): { flow: Flow; id: string } {
  const id = newId(t, flow);
  const node = { id, ...defaultKind(t) } as FlowNode;
  let next: Flow = { ...flow, nodes: [...flow.nodes, node] };
  if (after && t !== "read_file") next = connect(next, after, id);
  return { flow: next, id };
}

export function removeNode(flow: Flow, id: string): Flow {
  return { nodes: flow.nodes.filter((n) => n.id !== id), edges: flow.edges.filter((e) => e.from !== id && e.to !== id) };
}

export function updateNode(flow: Flow, id: string, kind: NodeKind): Flow {
  return { ...flow, nodes: flow.nodes.map((n) => (n.id === id ? ({ id, ...kind } as FlowNode) : n)) };
}

/** Posición para un nodo nuevo: a la derecha del anterior, o debajo del último. */
export function placeAfter(pos: Record<string, Pos>, after: string | null): Pos {
  if (after && pos[after]) return { x: pos[after].x + 220, y: pos[after].y };
  const ys = Object.values(pos).map((p) => p.y);
  return { x: 40, y: ys.length ? Math.max(...ys) + 130 : 60 };
}

export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Inserta un nodo justo después de `after`: el nuevo toma las salidas que tenía `after`. */
export function insertAfter(flow: Flow, kind: NodeKind, after: string): { flow: Flow; id: string } {
  const id = newId(kind.type, flow);
  const node = { id, ...kind } as FlowNode;
  const moved = flow.edges.map((e) => (e.from === after ? { from: id, to: e.to } : e));
  return { flow: { nodes: [...flow.nodes, node], edges: [...moved, { from: after, to: id }] }, id };
}

/** Todos los nodos de los que depende `id`, incluido él. */
export function ancestors(flow: Flow, id: string): string[] {
  const out: string[] = [];
  let cur: string | null = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) { seen.add(cur); out.push(cur); cur = inputOf(flow, cur); }
  return out;
}
