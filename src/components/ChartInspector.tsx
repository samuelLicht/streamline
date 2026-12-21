import type { AggName, ChartKind, Column, Grain } from "../lib/api";
import { CHART_KINDS, type DashChart, type Size } from "../lib/dashboard";
import { isNumericType } from "../lib/format";
import type { T } from "../lib/i18n";

interface Props {
  t: T;
  chart: DashChart;
  /** Nodos que se pueden graficar: id y nombre visible. */
  nodes: { id: string; label: string }[];
  columns: Column[] | null;
  onChange: (c: DashChart) => void;
  onKind: (k: ChartKind) => void;
  onMove: (step: -1 | 1) => void;
  onDelete: () => void;
}

const AGGS: AggName[] = ["count", "sum", "avg", "min", "max"];
const GRAINS: Grain[] = ["day", "week", "month", "year"];
const SIZES: Size[] = [1, 2, 4];

function Select({ id, label, value, options, onChange, empty }: { id: string; label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; empty?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {empty && <option value="">—</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function ChartInspector({ t, chart: c, nodes, columns, onChange, onKind, onMove, onDelete }: Props) {
  const cols = columns ?? [];
  const all = cols.map((x) => ({ value: x.name, label: x.name }));
  const nums = cols.filter((x) => isNumericType(x.data_type)).map((x) => ({ value: x.name, label: x.name }));
  const xType = cols.find((x) => x.name === c.x)?.data_type ?? "";
  const isDateX = /^(DATE|TIMESTAMP)/i.test(xType);
  const set = (patch: Partial<DashChart>) => onChange({ ...c, ...patch });
  const measure = (
    <>
      <Select id="ch-agg" label={t.dash.measure} value={c.agg} options={AGGS.map((a) => ({ value: a, label: t.aggs[a] }))} onChange={(v) => set({ agg: v as AggName })} />
      {c.agg !== "count" && <Select id="ch-y" label={t.column} value={c.y ?? ""} options={nums} onChange={(v) => set({ y: v || null })} empty />}
    </>
  );

  return (
    <aside className="side" aria-label={t.inspector} onClick={(e) => e.stopPropagation()}>
      <div>
        <div className="label">{t.inspector}</div>
        <h2 className="node-title">{t.chartKinds[c.kind]}</h2>
      </div>
      <Select id="ch-kind" label={t.dash.kind} value={c.kind} options={CHART_KINDS.map((k) => ({ value: k, label: t.chartKinds[k] }))} onChange={(v) => onKind(v as ChartKind)} />
      <Select id="ch-node" label={t.dash.dataFrom} value={c.node} options={nodes.map((n) => ({ value: n.id, label: n.label }))} onChange={(v) => set({ node: v })} />
      {columns === null ? <p className="meta">{t.dash.nodeNotReady}</p> : (
        <>
          {(c.kind === "bar" || c.kind === "table") && <Select id="ch-x" label={t.dash.category} value={c.x ?? ""} options={all} onChange={(v) => set({ x: v || null })} empty />}
          {c.kind === "line" && (
            <>
              <Select id="ch-x" label={t.dash.xAxis} value={c.x ?? ""} options={all} onChange={(v) => set({ x: v || null })} empty />
              {isDateX && <Select id="ch-grain" label={t.dash.grain} value={c.grain ?? ""} options={GRAINS.map((g) => ({ value: g, label: t.grains[g] }))} onChange={(v) => set({ grain: (v || null) as Grain | null })} empty />}
            </>
          )}
          {(c.kind === "bar" || c.kind === "line" || c.kind === "kpi" || c.kind === "table") && measure}
          {c.kind === "scatter" && (
            <>
              <Select id="ch-x" label={t.dash.xAxis} value={c.x ?? ""} options={nums} onChange={(v) => set({ x: v || null })} empty />
              <Select id="ch-y" label={t.dash.yAxis} value={c.y ?? ""} options={nums} onChange={(v) => set({ y: v || null })} empty />
              <p className="meta">{t.dash.sampleHint}</p>
            </>
          )}
          {c.kind === "histogram" && (
            <>
              <Select id="ch-y" label={t.column} value={c.y ?? ""} options={nums} onChange={(v) => set({ y: v || null })} empty />
              <div className="field">
                <label htmlFor="ch-bins">{t.dash.bins}</label>
                <input id="ch-bins" className="input" type="number" min={2} max={100} value={c.bins ?? 20} onChange={(e) => set({ bins: Math.min(100, Math.max(2, Number(e.target.value) || 20)) })} />
              </div>
            </>
          )}
          {(c.kind === "bar" || c.kind === "table") && (
            <div className="field">
              <label htmlFor="ch-limit">{t.dash.limit}</label>
              <input id="ch-limit" className="input" type="number" min={1} max={500} value={c.limit ?? 20} onChange={(e) => set({ limit: Math.min(500, Math.max(1, Number(e.target.value) || 20)) })} />
            </div>
          )}
        </>
      )}
      <div className="field">
        <label htmlFor="ch-title">{t.dash.title}</label>
        <input id="ch-title" className="input" value={c.title} placeholder={t.dash.titleAuto} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <Select id="ch-size" label={t.dash.size} value={String(c.size)} options={SIZES.map((s) => ({ value: String(s), label: t.dash.sizes[s] }))} onChange={(v) => set({ size: Number(v) as Size })} />
      <div className="row-btns">
        <button className="btn small" onClick={() => onMove(-1)}>{t.dash.moveBack}</button>
        <button className="btn small" onClick={() => onMove(1)}>{t.dash.moveForward}</button>
      </div>
      <button className="btn danger" onClick={onDelete}>{t.dash.delete}</button>
    </aside>
  );
}
