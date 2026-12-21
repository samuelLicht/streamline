import { useEffect, useState } from "react";
import { api, type DashFilter, type FilterValue, type Flow, type Page } from "../lib/api";
import { chartReady, chartTitle, type DashChart, type Dashboard as Dash } from "../lib/dashboard";
import { formatCell, formatKpi, formatMs } from "../lib/format";
import type { T } from "../lib/i18n";
import { ChartView } from "./ChartView";

interface CardProps {
  chart: DashChart;
  flow: Flow;
  filters: DashFilter[];
  ready: boolean;
  t: T;
  locale: string;
  theme: string;
  selected: boolean;
  onSelect: () => void;
  onPick: (value: FilterValue) => void;
}

function Card({ chart, flow, filters, ready, t, locale, theme, selected, onSelect, onPick }: CardProps) {
  const [data, setData] = useState<{ page: Page; millis: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canRun = ready && chartReady(chart);

  useEffect(() => {
    if (!canRun) { setData(null); setError(null); return; }
    let live = true;
    const timer = setTimeout(() => {
      api.chartData(flow, chart, filters)
        .then((r) => { if (live) { setData({ page: r.data, millis: r.millis }); setError(null); } })
        .catch((e) => { if (live) setError(String(e)); });
    }, 150);
    return () => { live = false; clearTimeout(timer); };
  }, [flow, chart, filters, canRun]);

  // Valores que este gráfico eligió, para resaltarlos.
  const mine = filters.find((f) => f.from_chart === chart.id && f.column === chart.x)?.values ?? [];
  const title = chartTitle(chart, t);
  const pickable = chart.kind === "bar" || chart.kind === "line" || chart.kind === "table";

  let body: React.ReactNode;
  if (!canRun) body = <p className="meta">{ready ? t.dash.configure : t.dash.nodeNotReady}</p>;
  else if (error) body = <p className="meta error-text" title={error}>{t.dash.chartError}</p>;
  else if (!data) body = <p className="meta">{t.loading}</p>;
  else if (data.page.rows.length === 0) body = <p className="meta">{t.dash.noRows}</p>;
  else if (chart.kind === "kpi") {
    const v = data.page.rows[0]?.[0];
    const text = formatKpi(v, locale);
    body = <div className={`kpi${text.length > 9 ? " long" : ""}`} aria-live="polite" title={formatCell(v, locale)}>{text}</div>;
  } else if (chart.kind === "table") {
    const cols = data.page.columns;
    body = (
      <div className="dash-table">
        <table>
          <thead><tr>{cols.map((c) => (
            <th key={c.name} className={c.name === "etiqueta" ? undefined : "num"}>
              {c.name === "etiqueta" ? chart.x : c.name === "filas" ? t.dash.rowsCount : chart.agg === "count" ? t.dash.rowsCount : `${t.aggs[chart.agg]} ${t.dash.of} ${chart.y}`}
            </th>
          ))}</tr></thead>
          <tbody>
            {data.page.rows.map((r, i) => {
              const on = mine.some((m) => m === r[0]);
              return (
                <tr key={i} className={on ? "on" : undefined}>
                  {r.map((v, j) => (
                    <td key={j} className={j > 0 || typeof v === "number" ? "num" : undefined}>
                      {j === 0 && chart.x
                        ? <button className="linkish" onClick={(e) => { e.stopPropagation(); onPick(r[0] as FilterValue); }} aria-pressed={on}>{formatCell(v, locale)}</button>
                        : formatCell(v, locale)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  } else {
    body = (
      <ChartView
        kind={chart.kind}
        page={data.page}
        locale={locale}
        theme={theme}
        selected={mine}
        onPick={pickable ? onPick : undefined}
        ariaLabel={title}
        grain={chart.kind === "line" ? chart.grain : null}
      />
    );
  }

  return (
    <section
      className={`dash-card size-${chart.size}${selected ? " selected" : ""}`}
      aria-label={title}
      onClick={(e) => { e.stopPropagation(); onSelect(); }}
    >
      <header>
        <h3>{title}</h3>
        <span className="meta">{t.chartKinds[chart.kind]}</span>
      </header>
      <div className={`dash-body kind-${chart.kind}`}>{body}</div>
      {data && <footer className="meta">{formatMs(data.millis, locale)}{pickable ? ` · ${t.dash.clickToFilter}` : ""}</footer>}
    </section>
  );
}

interface Props {
  flow: Flow;
  dash: Dash;
  readyNodes: Set<string>;
  t: T;
  locale: string;
  theme: string;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onFilters: (filters: DashFilter[]) => void;
  onPick: (chart: DashChart, value: FilterValue) => void;
  onAdd: () => void;
}

export function Dashboard({ flow, dash, readyNodes, t, locale, theme, selected, onSelect, onFilters, onPick, onAdd }: Props) {
  const show = (v: FilterValue) => (v === null ? "∅" : String(v));
  return (
    <div className="dash" onClick={() => onSelect(null)}>
      <div className="dash-bar" onClick={(e) => e.stopPropagation()}>
        <button className="btn primary" onClick={onAdd} disabled={readyNodes.size === 0}>{t.dash.add}</button>
        <div className="chips" aria-label={t.dash.filters}>
          {dash.filters.length === 0 && <span className="meta">{t.dash.noFilters}</span>}
          {dash.filters.map((f, i) => (
            <span key={`${f.column}-${i}`} className="chip">
              <b>{f.column}</b> = {f.values.map(show).join(", ")}
              <button
                aria-label={`${t.dash.removeFilter}: ${f.column}`}
                onClick={() => onFilters(dash.filters.filter((_, j) => j !== i))}
              >×</button>
            </span>
          ))}
          {dash.filters.length > 1 && <button className="btn small" onClick={() => onFilters([])}>{t.dash.clearFilters}</button>}
        </div>
      </div>
      {dash.charts.length === 0 ? (
        <div className="empty">
          <h1>{t.dash.emptyTitle}</h1>
          <p>{readyNodes.size ? t.dash.emptyBody : t.dash.emptyNoFlow}</p>
        </div>
      ) : (
        <div className="dash-grid">
          {dash.charts.map((c) => (
            <Card
              key={c.id}
              chart={c}
              flow={flow}
              filters={dash.filters}
              ready={readyNodes.has(c.node)}
              t={t}
              locale={locale}
              theme={theme}
              selected={selected === c.id}
              onSelect={() => onSelect(c.id)}
              onPick={(v) => onPick(c, v)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
