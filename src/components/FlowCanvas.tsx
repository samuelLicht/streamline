import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge,
  type FinalConnectionState,
  type Node,
  type NodeChangeset,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo } from "react";
import type { Flow, Port } from "../lib/api";
import { catOf, inputsNeeded, type Cat, type Pos } from "../lib/flowModel";

export type NodeState = "idle" | "ok" | "error";

interface CardData extends Record<string, unknown> {
  title: string;
  detail: string;
  cat: Cat;
  catLabel: string;
  state: NodeState;
  stateLabel: string;
  selected: boolean;
  inputs: 0 | 1 | 2 | "many";
  hasOutput: boolean;
  portLabels: [string, string];
}

const stateColor: Record<NodeState, string> = { idle: "var(--muted)", ok: "var(--ok)", error: "var(--bad)" };

function Card({ data }: NodeProps<Node<CardData>>) {
  return (
    <div className={`node${data.selected ? " selected" : ""}`} style={{ position: "relative" }}>
      {data.inputs === 2 ? (
        <>
          <Handle id="left" type="target" position={Position.Left} style={{ top: "32%" }} title={data.portLabels[0]} aria-label={data.portLabels[0]} />
          <Handle id="right" type="target" position={Position.Left} style={{ top: "72%" }} title={data.portLabels[1]} aria-label={data.portLabels[1]} />
        </>
      ) : data.inputs !== 0 && <Handle type="target" position={Position.Left} className={data.inputs === "many" ? "many" : undefined} />}
      <span className="state" style={{ background: stateColor[data.state] }} title={data.stateLabel} aria-label={data.stateLabel} />
      <div className="kind"><span className="dot" style={{ background: `var(--cat-${data.cat})` }} />{data.catLabel}</div>
      <div className="title">{data.title}</div>
      <div className="detail" title={data.detail}>{data.detail}</div>
      {data.hasOutput && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

const nodeTypes = { card: Card };

interface Props {
  flow: Flow;
  positions: Record<string, Pos>;
  labels: Record<string, [string, string]>;
  catLabels: Record<Cat, string>;
  states: Record<string, NodeState>;
  stateLabels: Record<NodeState, string>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, pos: Pos) => void;
  onConnect: (from: string, to: string, port: Port | null) => void;
  portLabels: [string, string];
  onDelete: (id: string) => void;
  /** Se soltó una conexión en un espacio vacío: abrir el buscador de nodos. */
  onDropConnection: (from: string, screen: { x: number; y: number }, flowPos: Pos) => void;
}

export function FlowCanvas(p: Props) {
  const rf = useReactFlow();
  const nodes = useMemo<Node<CardData>[]>(
    () =>
      p.flow.nodes.map((n) => {
        const [title, detail] = p.labels[n.id] ?? [n.type, ""];
        const cat = catOf(n.type);
        const state = p.states[n.id] ?? "idle";
        return {
          id: n.id,
          type: "card",
          position: p.positions[n.id] ?? { x: 0, y: 0 },
          selected: p.selected === n.id,
          data: { title, detail, cat, catLabel: p.catLabels[cat], state, stateLabel: p.stateLabels[state], selected: p.selected === n.id, inputs: inputsNeeded(n.type), hasOutput: n.type !== "export", portLabels: p.portLabels },
        };
      }),
    [p.flow, p.positions, p.labels, p.catLabels, p.states, p.stateLabels, p.selected, p.portLabels],
  );
  const edges = useMemo<Edge[]>(
    () => p.flow.edges.map((e) => ({ id: `${e.from}->${e.to}:${e.port ?? ""}`, source: e.from, target: e.to, targetHandle: e.port ?? undefined, style: { stroke: "var(--muted)", strokeWidth: 2 } })),
    [p.flow],
  );

  // Encuadra el flujo cuando se agrega o se borra un nodo.
  const count = p.flow.nodes.length;
  useEffect(() => {
    const id = requestAnimationFrame(() => rf.fitView({ maxZoom: 1, duration: 200 }));
    return () => cancelAnimationFrame(id);
  }, [count, rf]);

  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node<CardData>>) => {
      for (const c of changes.toArray()) {
        if (c.type === "position" && c.position) p.onMove(c.id, c.position);
        if (c.type === "remove") p.onDelete(c.id);
      }
    },
    [p],
  );

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      if (state.isValid || !state.fromNode || state.fromHandle?.type !== "source") return;
      const pt = "changedTouches" in event ? event.changedTouches[0] : event;
      const screen = { x: pt.clientX, y: pt.clientY };
      p.onDropConnection(state.fromNode.id, screen, rf.screenToFlowPosition(screen));
    },
    [p, rf],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onConnect={(c) => c.source && c.target && p.onConnect(c.source, c.target, (c.targetHandle as Port | null) ?? null)}
      onConnectEnd={onConnectEnd}
      onNodeClick={(_, n) => p.onSelect(n.id)}
      onPaneClick={() => p.onSelect(null)}
      deleteKeyCode={["Delete", "Backspace"]}
      fitView
      fitViewOptions={{ maxZoom: 1 }}
      minZoom={0.3}
      maxZoom={1.6}
    >
      <Background color="var(--grid-dot)" gap={20} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
