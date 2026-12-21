import type { DashFilter, Flow, FlowNode } from "./api";
import { CHART_KINDS, emptyDashboard, type DashChart, type Dashboard } from "./dashboard";
import { PALETTE, type Pos } from "./flowModel";

/** Formato de los archivos .streamline. Si cambia, sube la versión y lee las anteriores. */
export const FLOW_FILE_VERSION = 1;

interface FlowFile {
  app: "streamline";
  version: number;
  flow: Flow;
  positions: Record<string, Pos>;
  dashboard?: Dashboard;
}

const KNOWN = new Set<string>(PALETTE.flatMap((g) => g.types));

/** Guarda el flujo sin las tablas del motor: esas cambian en cada sesión. */
export function serializeFlow(flow: Flow, positions: Record<string, Pos>, dashboard: Dashboard = emptyDashboard()): string {
  const nodes = flow.nodes.map((n) => (n.type === "read_file" ? ({ ...n, source: null } as FlowNode) : n));
  const used = new Set(nodes.map((n) => n.id));
  const pos = Object.fromEntries(Object.entries(positions).filter(([id]) => used.has(id)));
  const file: FlowFile = { app: "streamline", version: FLOW_FILE_VERSION, flow: { nodes, edges: flow.edges }, positions: pos, dashboard };
  return JSON.stringify(file, null, 2) + "\n";
}

/** Lee un .streamline. Devuelve null si no es un flujo válido. */
export function parseFlowFile(text: string): { flow: Flow; positions: Record<string, Pos>; dashboard: Dashboard } | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== "object") return null;
  const f = data as Partial<FlowFile>;
  if (f.app !== "streamline" || typeof f.version !== "number" || f.version > FLOW_FILE_VERSION) return null;
  const flow = f.flow;
  if (!flow || !Array.isArray(flow.nodes) || !Array.isArray(flow.edges)) return null;
  const ids = new Set<string>();
  for (const n of flow.nodes) {
    if (!n || typeof n.id !== "string" || !KNOWN.has(n.type) || ids.has(n.id)) return null;
    ids.add(n.id);
  }
  const edges = flow.edges.filter((e) => e && ids.has(e.from) && ids.has(e.to) && (e.port == null || e.port === "left" || e.port === "right"));
  const nodes = flow.nodes.map((n) => (n.type === "read_file" ? ({ ...n, source: null } as FlowNode) : n));
  const positions: Record<string, Pos> = {};
  let i = 0;
  for (const n of nodes) {
    const p = f.positions?.[n.id];
    positions[n.id] = p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : { x: 40 + 220 * i, y: 60 };
    i++;
  }
  return { flow: { nodes, edges }, positions, dashboard: parseDashboard(f.dashboard, ids) };
}

const KINDS = new Set<string>(CHART_KINDS);
const isPrimitive = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);

/** El tablero es opcional: los flujos de la versión 0.2 no lo tienen. */
function parseDashboard(raw: unknown, nodeIds: Set<string>): Dashboard {
  if (!raw || typeof raw !== "object") return emptyDashboard();
  const d = raw as Partial<Dashboard>;
  const charts = (Array.isArray(d.charts) ? d.charts : []).filter(
    (c): c is DashChart => !!c && typeof c.id === "string" && KINDS.has(c.kind) && nodeIds.has(c.node),
  ).map((c) => ({ ...c, title: typeof c.title === "string" ? c.title : "", size: [1, 2, 4].includes(c.size) ? c.size : 2 }));
  const filters = (Array.isArray(d.filters) ? d.filters : []).filter(
    (f): f is DashFilter => !!f && typeof f.column === "string" && Array.isArray(f.values) && f.values.every(isPrimitive),
  );
  return { charts, filters };
}
