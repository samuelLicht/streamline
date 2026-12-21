import type { Flow, FlowEdge, FlowNode, NodeKind, Port } from "./api";

export type NodeType = NodeKind["type"];
export type Cat = "in" | "clean" | "tx" | "out";
export interface Pos { x: number; y: number }

/** Nodos disponibles en esta fase, en el orden de la paleta. */
export const PALETTE: { cat: Cat; types: NodeType[] }[] = [
  { cat: "in", types: ["read_file"] },
  { cat: "clean", types: ["select_columns", "change_type", "filter", "remove_duplicates", "fill_nulls", "clean_text"] },
  { cat: "tx", types: ["formula", "group_by", "join", "union", "sort"] },
  { cat: "out", types: ["export"] },
];

export const catOf = (t: NodeType): Cat => PALETTE.find((g) => g.types.includes(t))?.cat ?? "clean";

/** Cuántas entradas lleva cada nodo: 0, 1, 2 (izquierda y derecha) o "many" (dos o más). */
export function inputsNeeded(t: NodeType): 0 | 1 | 2 | "many" {
  if (t === "read_file") return 0;
  if (t === "join") return 2;
  if (t === "union") return "many";
  return 1;
}

export function defaultKind(t: NodeType): NodeKind {
  switch (t) {
    case "read_file": return { type: "read_file", path: "", format: "csv", source: null };
    case "select_columns": return { type: "select_columns", columns: [] };
    case "change_type": return { type: "change_type", column: "", to: "decimal", format: null };
    case "filter": return { type: "filter", column: "", op: "eq", value: "" };
    case "remove_duplicates": return { type: "remove_duplicates", columns: [] };
    case "group_by": return { type: "group_by", keys: [], aggregates: [{ func: "count", column: null, alias: "filas" }] };
    case "sort": return { type: "sort", keys: [] };
    case "fill_nulls": return { type: "fill_nulls", column: "", strategy: "value", value: "" };
    case "clean_text": return { type: "clean_text", column: "", ops: ["trim", "collapse_spaces"] };
    case "formula": return { type: "formula", name: "nueva_columna", expr: "", replace: false };
    case "join": return { type: "join", kind: "left", left_on: "", right_on: "" };
    case "union": return { type: "union" };
    case "export": return { type: "export", path: "", format: "csv" };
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
    case "fill_nulls": return !!n.column && (n.strategy !== "value" || (n.value !== "" && n.value !== null && n.value !== undefined));
    case "clean_text": return !!n.column && n.ops.length > 0;
    case "formula": return !!n.name.trim() && !!n.expr.trim();
    case "join": return !!n.left_on && !!n.right_on;
    case "union": return true;
    case "export": return true;
  }
}

let counter = 0;
export function newId(t: NodeType, flow: Flow): string {
  const used = new Set(flow.nodes.map((n) => n.id));
  let id: string;
  do { id = `${t}_${++counter}`; } while (used.has(id));
  return id;
}

/** Entradas de un nodo, con la de la izquierda primero (como las ordena el motor). */
export function inputsOf(flow: Flow, id: string): string[] {
  const rank = (e: FlowEdge) => (e.port === "left" ? 0 : e.port === "right" ? 2 : 1);
  return flow.edges.filter((e) => e.to === id).sort((a, b) => rank(a) - rank(b)).map((e) => e.from);
}

export const inputOf = (flow: Flow, id: string): string | null => inputsOf(flow, id)[0] ?? null;

/** La entrada conectada a un puerto ("left" o "right") de "Unir tablas". */
export const inputAt = (flow: Flow, id: string, port: Port): string | null =>
  flow.edges.find((e) => e.to === id && e.port === port)?.from ?? null;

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

/**
 * Conecta `from` → `to`. Los nodos de una entrada reemplazan la que tenían;
 * "Unir tablas" tiene una por puerto; "Apilar" acepta varias. Nunca hay ciclos.
 */
export function connect(flow: Flow, from: string, to: string, port?: Port | null): Flow {
  if (from === to) return flow;
  const target = flow.nodes.find((n) => n.id === to);
  if (!target) return flow;
  const need = inputsNeeded(target.type);
  if (need === 0 || descendants(flow, to).has(from)) return flow;
  if (need === "many") {
    if (flow.edges.some((e) => e.from === from && e.to === to)) return flow;
    return { ...flow, edges: [...flow.edges, { from, to }] };
  }
  if (need === 2) {
    const p: Port = port ?? (inputAt(flow, to, "left") ? "right" : "left");
    const kept = flow.edges.filter((e) => !(e.to === to && (e.port === p || e.from === from)));
    return { ...flow, edges: [...kept, { from, to, port: p }] };
  }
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
  const moved = flow.edges.map((e) => (e.from === after ? { ...e, from: id } : e));
  if (inputsNeeded(kind.type) === 0) return { flow: { nodes: [...flow.nodes, node], edges: flow.edges }, id };
  const edge: FlowEdge = inputsNeeded(kind.type) === 2 ? { from: after, to: id, port: "left" } : { from: after, to: id };
  return { flow: { nodes: [...flow.nodes, node], edges: [...moved, edge] }, id };
}

/** Todos los nodos de los que depende `id`, incluido él (primero). */
export function ancestors(flow: Flow, id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    out.push(cur);
    stack.push(...inputsOf(flow, cur));
  }
  return out;
}

/** ¿Tiene el nodo las entradas que necesita? */
export function hasInputs(flow: Flow, n: FlowNode): boolean {
  const need = inputsNeeded(n.type);
  const got = inputsOf(flow, n.id).length;
  if (need === "many") return got >= 2;
  if (need === 2) return !!inputAt(flow, n.id, "left") && !!inputAt(flow, n.id, "right");
  return got === need;
}

/** ¿Se puede correr el nodo? Él y todo lo anterior configurado y bien conectado. */
export function isReady(flow: Flow, id: string): boolean {
  return ancestors(flow, id).every((a) => {
    const n = flow.nodes.find((x) => x.id === a);
    return !!n && isConfigured(n) && hasInputs(flow, n);
  });
}
