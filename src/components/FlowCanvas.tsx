import { Background, Handle, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo } from "react";
import type { Flow, FlowNode } from "../lib/api";

export type NodeState = "idle" | "ok" | "error";
type Cat = "in" | "clean" | "tx" | "out";

interface CardData extends Record<string, unknown> {
  title: string;
  detail: string;
  cat: Cat;
  catLabel: string;
  state: NodeState;
  selected: boolean;
}

const catOf = (n: FlowNode): Cat =>
  n.type === "read_file" ? "in" : n.type === "group_by" || n.type === "sort" ? "tx" : "clean";

const stateColor: Record<NodeState, string> = { idle: "var(--muted)", ok: "var(--ok)", error: "var(--bad)" };

function Card({ data }: NodeProps<Node<CardData>>) {
  return (
    <div className={`node${data.selected ? " selected" : ""}`} style={{ position: "relative" }}>
      <Handle type="target" position={Position.Left} />
      <span className="state" style={{ background: stateColor[data.state] }} aria-label={data.state} />
      <div className="kind"><span className="dot" style={{ background: `var(--cat-${data.cat})` }} />{data.catLabel}</div>
      <div className="title">{data.title}</div>
      <div className="detail" title={data.detail}>{data.detail}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { card: Card };

interface Props {
  flow: Flow;
  titles: Record<string, [string, string]>;
  catLabels: Record<Cat, string>;
  states: Record<string, NodeState>;
  selected: string | null;
  onSelect: (id: string) => void;
}

const POS: Record<string, [number, number]> = {
  leer: [0, 105], dup: [210, 40], filtro: [420, 170], cols: [630, 40], agrupar: [840, 170], orden: [1050, 105],
};

export function FlowCanvas({ flow, titles, catLabels, states, selected, onSelect }: Props) {
  const nodes = useMemo<Node<CardData>[]>(
    () =>
      flow.nodes.map((n, i) => {
        const [title, detail] = titles[n.id] ?? [n.type, ""];
        const cat = catOf(n);
        return {
          id: n.id,
          type: "card",
          position: { x: POS[n.id]?.[0] ?? i * 200, y: POS[n.id]?.[1] ?? 40 },
          data: { title, detail, cat, catLabel: catLabels[cat], state: states[n.id] ?? "idle", selected: selected === n.id },
        };
      }),
    [flow, titles, catLabels, states, selected],
  );
  const edges = useMemo<Edge[]>(
    () => flow.edges.map((e) => ({ id: `${e.from}-${e.to}`, source: e.from, target: e.to, style: { stroke: "var(--muted)", strokeWidth: 2 } })),
    [flow],
  );
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      fitView
      nodesDraggable={false}
      nodesConnectable={false}
      onNodeClick={(_, n) => onSelect(n.id)}
    >
      <Background color="var(--grid-dot)" gap={20} />
    </ReactFlow>
  );
}
