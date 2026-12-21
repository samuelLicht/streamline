import { open, save } from "@tauri-apps/plugin-dialog";
import { ReactFlowProvider } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import chartLib from "echarts/dist/echarts.min.js?raw";
import { DataGrid } from "./components/DataGrid";
import { FlowCanvas, type NodeState } from "./components/FlowCanvas";
import { Inspector } from "./components/Inspector";
import { NodeSearch } from "./components/NodeSearch";
import { Palette } from "./components/Palette";
import { UpdatePanel } from "./components/UpdatePanel";
import { ChartInspector } from "./components/ChartInspector";
import { Dashboard } from "./components/Dashboard";
import { demoDashboard, emptyDashboard, moveChart, newChartId, pruneDashboard, suggestChart, toggleFilter, type Dashboard as Dash } from "./lib/dashboard";
import { api, inTauri, type Column, type EngineInfo, type ExportFormat, type Flow, type FunctionInfo, type Loaded, type NodeKind, type Page } from "./lib/api";
import {
  addNode, connect, defaultKind, descendants, insertAfter, inputAt, inputOf, inputsOf, isReady, removeNode, updateNode, placeAfter,
  type NodeType, type Pos,
} from "./lib/flowModel";
import { parseFlowFile, serializeFlow } from "./lib/flowFile";
import { formatMs, isNumericType } from "./lib/format";
import { dicts, localeOf, type Lang } from "./lib/i18n";
import { friendlyError } from "./lib/errors";
import { nodeLabel } from "./lib/labels";
import { buildReport } from "./lib/report";

const DEMO_ROWS = 1_000_000;

/** Corre a la derecha lo que quedó después de un nodo insertado en medio, para que no se tapen. */
function shiftRight(flow: Flow, id: string, pos: Record<string, Pos>): Record<string, Pos> {
  const out = { ...pos };
  for (const d of descendants(flow, id)) if (d !== id && out[d]) out[d] = { x: out[d].x + 220, y: out[d].y };
  return out;
}
const FILE_EXTENSIONS = ["csv", "tsv", "txt", "xlsx", "xlsm", "xls", "xlsb", "ods", "json", "jsonl", "ndjson", "parquet"];
const EXPORT_EXT: Record<ExportFormat, string> = { csv: "csv", excel: "xlsx", parquet: "parquet", json: "json" };

export function App() {
  return (
    <ReactFlowProvider>
      <Studio />
    </ReactFlowProvider>
  );
}

function Studio() {
  const [lang, setLang] = useState<Lang>("es");
  const [theme, setTheme] = useState<"light" | "dark">(window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const t = dicts[lang];
  const locale = localeOf(lang);
  const [info, setInfo] = useState<EngineInfo | null>(null);
  const [flow, setFlow] = useState<Flow>({ nodes: [], edges: [] });
  const [positions, setPositions] = useState<Record<string, Pos>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [sources, setSources] = useState<Record<string, Loaded>>({});
  const [states, setStates] = useState<Record<string, NodeState>>({});
  const [preview, setPreview] = useState<{ page: Page; millis: number; id: string } | null>(null);
  const [inputCols, setInputCols] = useState<Column[] | null>(null);
  const [rightCols, setRightCols] = useState<Column[] | null>(null);
  const [functions, setFunctions] = useState<FunctionInfo[]>([]);
  const [sql, setSql] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<"preview" | "table">("preview");
  const [total, setTotal] = useState<number | null>(null);
  const [search, setSearch] = useState<{ from: string; screen: { x: number; y: number }; pos: Pos } | null>(null);
  const seq = useRef(0);
  const [screen, setScreen] = useState<"flow" | "dashboard">("flow");
  const [dash, setDash] = useState<Dash>(emptyDashboard());
  const [chartSel, setChartSel] = useState<string | null>(null);
  const [chartCols, setChartCols] = useState<Column[] | null>(null);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    if (!inTauri()) return;
    api.engineInfo().then(setInfo).catch((e) => setError(String(e)));
    api.formulaFunctions().then(setFunctions).catch(() => setFunctions([]));
  }, []);

  const node = flow.nodes.find((n) => n.id === selected) ?? null;
  const sourceOf = (n: typeof node) => (n && n.type === "read_file" && n.source ? sources[n.source] : undefined);

  /** Cambia el flujo y marca como "sin ejecutar" lo que depende de lo que cambió. */
  const change = useCallback((next: Flow, touched: string[]) => {
    setFlow(next);
    setStates((s) => {
      const out = { ...s };
      for (const id of touched) for (const d of descendants(next, id)) delete out[d];
      return out;
    });
  }, []);

  // Vista previa, SQL y columnas de entrada del nodo seleccionado.
  useEffect(() => {
    if (!selected || !inTauri()) { setSql(""); setInputCols(null); setRightCols(null); return; }
    const my = ++seq.current;
    const timer = setTimeout(async () => {
      const me = flow.nodes.find((n) => n.id === selected);
      const colsOf = async (id: string | null) => (id && isReady(flow, id) ? api.flowColumns(flow, id) : null);
      try {
        if (me?.type === "join") {
          const [l, r] = await Promise.all([colsOf(inputAt(flow, selected, "left")), colsOf(inputAt(flow, selected, "right"))]);
          if (my === seq.current) { setInputCols(l); setRightCols(r); }
        } else {
          const cols = await colsOf(inputOf(flow, selected));
          if (my === seq.current) { setInputCols(cols); setRightCols(null); }
        }
        if (!isReady(flow, selected)) { if (my === seq.current) { setSql(""); setPreview(null); } return; }
        const s = await api.flowSql(flow, selected);
        const r = await api.flowPage(flow, selected, 0, 100);
        if (my !== seq.current) return;
        setSql(s);
        setPreview({ page: r.data, millis: r.millis, id: selected });
        setStates((st) => ({ ...st, [selected]: "ok" }));
        setError(null);
        setTotal(null);
      } catch (e) {
        if (my !== seq.current) return;
        setStates((st) => ({ ...st, [selected]: "error" }));
        setError(String(e));
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [flow, selected]);

  const loadFileInto = async (id: string | null, given?: { path: string; sheet?: string | null }) => {
    const path = given?.path ?? (await open({ multiple: false, filters: [{ name: t.fileFilter, extensions: FILE_EXTENSIONS }] }));
    if (!path || Array.isArray(path)) return;
    setBusy(true);
    setError(null);
    try {
      const loaded = await api.sourceLoad(path, given?.sheet);
      setSources((s) => ({ ...s, [loaded.source.table]: loaded }));
      const kind: NodeKind = { type: "read_file", path: loaded.source.path, format: loaded.source.format, source: loaded.source.table, sheet: loaded.source.sheet ?? null };
      if (id) {
        change(updateNode(flow, id, kind), [id]);
        setSelected(id);
      } else {
        const r = addNode(flow, "read_file", null);
        setPositions((p) => ({ ...p, [r.id]: placeAfter(p, null) }));
        change(updateNode(r.flow, r.id, kind), [r.id]);
        setSelected(r.id);
      }
      setNotice(`${loaded.source.rows.toLocaleString(locale)} ${t.rows} · ${formatMs(loaded.source.millis, locale)}`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const loadDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await api.demoGenerate(DEMO_ROWS);
      setSources((s) => ({ ...s, [d.loaded.source.table]: d.loaded }));
      const f = await api.demoFlow(d.loaded.source.path, d.loaded.source.table);
      const xs = [0, 220, 440, 660, 880, 1100];
      const ys = [105, 40, 170, 40, 170, 105];
      setPositions(Object.fromEntries(f.nodes.map((n, i) => [n.id, { x: xs[i] ?? i * 220, y: ys[i] ?? 60 }])));
      change(f, f.nodes.map((n) => n.id));
      setSelected(f.nodes[f.nodes.length - 1]?.id ?? null);
      // El tablero de ejemplo usa las ventas de 2026 (nodo "filtro").
      if (f.nodes.some((n) => n.id === "filtro")) { setDash(demoDashboard("filtro")); setChartSel(null); }
      setNotice(`${d.loaded.source.rows.toLocaleString(locale)} ${t.rows} · ${formatMs(d.loaded.source.millis, locale)}`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const addFromPalette = (ty: NodeType) => {
    if (ty === "read_file") { void loadFileInto(null); return; }
    const after = selected;
    const r = after ? insertAfter(flow, defaultKind(ty), after) : addNode(flow, ty, null);
    setPositions((p) => shiftRight(r.flow, r.id, { ...p, [r.id]: placeAfter(p, after) }));
    change(r.flow, [r.id]);
    setSelected(r.id);
  };

  const fix = (kind: NodeKind) => {
    if (!selected) return;
    const r = insertAfter(flow, kind, selected);
    setPositions((p) => shiftRight(r.flow, r.id, { ...p, [r.id]: placeAfter(p, selected) }));
    change(r.flow, [r.id]);
    setSelected(r.id);
  };

  const run = async () => {
    // Ejecuta los nodos uno por uno para encender su semáforo.
    setError(null);
    const start = performance.now();
    let done = 0;
    for (const n of flow.nodes) {
      if (!isReady(flow, n.id)) continue;
      try {
        await api.flowPage(flow, n.id, 0, 1);
        done += 1;
        setStates((s) => ({ ...s, [n.id]: "ok" }));
      } catch (e) {
        setStates((s) => ({ ...s, [n.id]: "error" }));
        setError(String(e));
      }
    }
    setNotice(`${t.ran} ${done}/${flow.nodes.length} · ${formatMs(performance.now() - start, locale)}`);
  };

  const copySql = async () => {
    await navigator.clipboard.writeText(sql);
    setNotice(t.copied);
  };
  const saveSql = async () => {
    const path = await save({ defaultPath: "flujo-streamline.sql", filters: [{ name: "SQL", extensions: ["sql"] }] });
    if (path) { await api.saveTextFile(path, sql + "\n"); setNotice(`${t.saved} ${path}`); }
  };

  const exportHtml = async () => {
    if (!preview) return;
    const cols = preview.page.columns;
    const valueCol = Math.max(0, cols.findIndex((c) => isNumericType(c.data_type)));
    const labelCol = Math.max(0, cols.findIndex((c, i) => i !== valueCol && !isNumericType(c.data_type)));
    const title = flow.nodes.find((n) => n.id === preview.id) ? t.node[flow.nodes.find((n) => n.id === preview.id)!.type] : "STREAMLINE";
    const html = buildReport({ title, page: preview.page, chartLib, labelCol, valueCol });
    const path = await save({ defaultPath: "informe-streamline.html", filters: [{ name: "HTML", extensions: ["html"] }] });
    if (path) { await api.saveTextFile(path, html); setNotice(`${t.saved} ${path}`); }
  };

  const chooseDest = async () => {
    if (node?.type !== "export") return;
    const ext = EXPORT_EXT[node.format];
    const path = await save({ defaultPath: `resultado.${ext}`, filters: [{ name: t.exportFormats[node.format], extensions: [ext] }] });
    if (path) change(updateNode(flow, node.id, { ...node, path: path.toLowerCase().endsWith(`.${ext}`) ? path : `${path}.${ext}` }), [node.id]);
  };

  const exportNow = async () => {
    if (node?.type !== "export") return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.flowExport(flow, node.id);
      setStates((s) => ({ ...s, [node.id]: "ok" }));
      setNotice(`${t.exported} ${r.path} · ${r.rows.toLocaleString(locale)} ${t.rows} · ${formatMs(r.millis, locale)}`);
    } catch (e) {
      setStates((s) => ({ ...s, [node.id]: "error" }));
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveFlow = async () => {
    const path = await save({ defaultPath: "mi-flujo.streamline", filters: [{ name: t.flowFilter, extensions: ["streamline"] }] });
    if (!path) return;
    const file = path.toLowerCase().endsWith(".streamline") ? path : `${path}.streamline`;
    try {
      await api.saveTextFile(file, serializeFlow(flow, positions, dash));
      setNotice(`${t.flowSaved} ${file}`);
    } catch (e) { setError(String(e)); }
  };

  const openFlow = async () => {
    const path = await open({ multiple: false, filters: [{ name: t.flowFilter, extensions: ["streamline"] }] });
    if (!path || Array.isArray(path)) return;
    setBusy(true);
    setError(null);
    try {
      const parsed = parseFlowFile(await api.flowFileOpen(path));
      if (!parsed) { setError(t.flowBadFile); return; }
      let next = parsed.flow;
      const missing: string[] = [];
      // Vuelve a cargar cada archivo del flujo en el motor.
      for (const n of next.nodes) {
        if (n.type !== "read_file" || !n.path) continue;
        try {
          const loaded = await api.sourceLoad(n.path, n.sheet);
          setSources((s) => ({ ...s, [loaded.source.table]: loaded }));
          next = updateNode(next, n.id, { ...n, source: loaded.source.table, sheet: loaded.source.sheet ?? n.sheet ?? null });
        } catch {
          missing.push(n.path);
        }
      }
      setPositions(parsed.positions);
      setDash(parsed.dashboard);
      setChartSel(null);
      setStates({});
      setPreview(null);
      setFlow(next);
      setSelected(null);
      if (missing.length) setError(t.missingFile.replace("{d}", missing.join(", ")));
      else setNotice(`${t.flowOpened}: ${path}`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const labels = useMemo(
    () => Object.fromEntries(flow.nodes.map((n) => [n.id, nodeLabel(n, t, n.type === "read_file" && n.source ? sources[n.source]?.source.rows : undefined, locale)])),
    [flow, t, sources, locale],
  );

  const fetchPreview = useCallback(async (offset: number, limit: number) => (preview?.page.rows ?? []).slice(offset, offset + limit), [preview]);
  const fetchAll = useCallback(async (offset: number, limit: number) => (selected ? (await api.flowPage(flow, selected, offset, limit)).data.rows : []), [flow, selected]);
  useEffect(() => {
    if (view !== "table" || !selected || !preview) return;
    api.flowCount(flow, selected).then((r) => setTotal(r.data)).catch((e) => setError(String(e)));
  }, [view, flow, selected, preview]);

  // Tablero: qué nodos tienen datos, columnas del gráfico elegido y limpieza al borrar nodos.
  const readyNodes = useMemo(() => new Set(flow.nodes.filter((n) => isReady(flow, n.id)).map((n) => n.id)), [flow]);
  const chartNodes = useMemo(
    () => flow.nodes.filter((n) => readyNodes.has(n.id)).map((n) => ({ id: n.id, label: `${labels[n.id]?.[0] ?? n.type} · ${labels[n.id]?.[1] ?? ""}` })),
    [flow, readyNodes, labels],
  );
  const selChart = dash.charts.find((c) => c.id === chartSel) ?? null;
  useEffect(() => { setDash((d) => pruneDashboard(d, new Set(flow.nodes.map((n) => n.id)))); }, [flow]);
  useEffect(() => {
    if (!selChart || !readyNodes.has(selChart.node)) { setChartCols(null); return; }
    let live = true;
    api.flowColumns(flow, selChart.node).then((c) => live && setChartCols(c)).catch(() => live && setChartCols(null));
    return () => { live = false; };
  }, [flow, selChart?.node, readyNodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const addChart = async () => {
    // Usa el nodo elegido en el flujo si tiene datos; si no, el último que tenga.
    const node = selected && readyNodes.has(selected) ? selected : [...readyNodes].pop();
    if (!node) return;
    try {
      const cols = await api.flowColumns(flow, node);
      const id = newChartId(dash);
      setDash((d) => ({ ...d, charts: [...d.charts, suggestChart("bar", node, cols, id)] }));
      setChartSel(id);
    } catch (e) { setError(String(e)); }
  };

  if (!inTauri()) return <div style={{ padding: 32 }}>{t.notInApp}</div>;

  const empty = flow.nodes.length === 0;
  const src = sourceOf(node);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">STREAMLINE</div>
        <div className="file">{t.phaseLabel}</div>
        <div className="seg" role="tablist" aria-label={t.views.flow}>
          <button role="tab" aria-selected={screen === "flow"} className={screen === "flow" ? "on" : ""} onClick={() => setScreen("flow")}>{t.views.flow}</button>
          <button role="tab" aria-selected={screen === "dashboard"} className={screen === "dashboard" ? "on" : ""} onClick={() => setScreen("dashboard")}>{t.views.dashboard}</button>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={openFlow} disabled={busy}>{t.openFlow}</button>
        <button className="btn" onClick={saveFlow} disabled={empty}>{t.saveFlow}</button>
        <button className="btn" onClick={() => setLang(lang === "es" ? "en" : "es")}>{t.language}</button>
        <button className="btn" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={t.theme}>{theme === "light" ? t.dark : t.light}</button>
        <button className="btn" onClick={exportHtml} disabled={!preview}>{t.exportHtml}</button>
        <button className="btn" onClick={() => window.print()} disabled={!preview}>{t.printPdf}</button>
        <button className="btn primary" onClick={run} disabled={empty}>{t.run}</button>
      </header>

      {screen === "flow" ? (
      <div className="main">
          <Palette t={t} onAdd={addFromPalette} disabled={empty} />
          <div className="work">
            <div className="canvas">
              {empty ? (
                <div className="empty">
                  <h1>{t.emptyTitle}</h1>
                  <p>{t.emptyBodyExcel}</p>
                  <div className="row-btns">
                    <button className="btn primary" onClick={() => loadFileInto(null)} disabled={busy}>{busy ? t.generating : t.openFile}</button>
                    <button className="btn" onClick={loadDemo} disabled={busy}>{t.demo}</button>
                  </div>
                </div>
              ) : (
                <FlowCanvas
                  flow={flow}
                  positions={positions}
                  labels={labels}
                  catLabels={t.cat}
                  states={states}
                  stateLabels={{ idle: t.stateIdle, ok: t.stateOk, error: t.stateError }}
                  selected={selected}
                  onSelect={setSelected}
                  onMove={(id, pos) => setPositions((p) => ({ ...p, [id]: pos }))}
                  onConnect={(a, b, port) => change(connect(flow, a, b, port), [b])}
                  portLabels={[t.leftTable, t.rightTable]}
                  onDelete={(id) => { change(removeNode(flow, id), []); if (selected === id) setSelected(null); }}
                  onDropConnection={(from, screen, pos) => setSearch({ from, screen, pos })}
                />
              )}
              {search && (
                <NodeSearch
                  t={t}
                  at={search.screen}
                  onClose={() => setSearch(null)}
                  onPick={(ty) => {
                    const r = addNode(flow, ty, search.from);
                    setPositions((p) => ({ ...p, [r.id]: search.pos }));
                    change(r.flow, [r.id]);
                    setSelected(r.id);
                    setSearch(null);
                  }}
                />
              )}
            </div>
            <div className="bottom">
              <section className="panel" aria-label={view === "preview" ? t.preview : t.table}>
                <div className="panel-head">
                  <button className={`btn${view === "preview" ? " primary" : ""}`} onClick={() => setView("preview")}>{t.preview}</button>
                  <button className={`btn${view === "table" ? " primary" : ""}`} onClick={() => setView("table")} disabled={!preview}>{t.table}</button>
                  <span className="spacer" />
                  <span className="meta">
                    {view === "preview" && preview ? `${preview.page.rows.length} ${t.rows} · ${formatMs(preview.millis, locale)}` : null}
                    {view === "table" && total !== null ? `${total.toLocaleString(locale)} ${t.rows}` : null}
                  </span>
                </div>
                {preview ? (
                  view === "preview" ? (
                    <DataGrid total={preview.page.rows.length} columns={preview.page.columns} fetchPage={fetchPreview} locale={locale} loadingText={t.loading} />
                  ) : (
                    <DataGrid total={total ?? 0} columns={preview.page.columns} fetchPage={fetchAll} locale={locale} loadingText={t.loading} />
                  )
                ) : (
                  <div className="meta">{selected ? t.configureNode : t.selectNode}</div>
                )}
              </section>
              <section className="panel" aria-label={t.sql}>
                <div className="panel-head">
                  <h2>{t.sql}</h2>
                  <span className="spacer" />
                  <button className="btn small" onClick={copySql} disabled={!sql}>{t.copySql}</button>
                  <button className="btn small" onClick={saveSql} disabled={!sql}>{t.saveSql}</button>
                </div>
                <pre className="sql">{sql}</pre>
              </section>
            </div>
          </div>
          {node ? (
            <Inspector
              t={t}
              locale={locale}
              node={node}
              columns={node.type === "read_file" ? (src?.source.columns ?? null) : inputCols}
              rightColumns={rightCols}
              inputCount={inputsOf(flow, node.id).length}
              source={src ? { rows: src.source.rows, millis: src.source.millis, profile: src.profile, sheets: src.source.sheets, sheet: src.source.sheet } : undefined}
              onChange={(k) => change(updateNode(flow, node.id, k), [node.id])}
              onDelete={() => { change(removeNode(flow, node.id), []); setSelected(null); }}
              onChooseFile={() => loadFileInto(node.id)}
              onChooseSheet={(sheet) => node.type === "read_file" && loadFileInto(node.id, { path: node.path, sheet })}
              onChooseDest={chooseDest}
              onExportNow={exportNow}
              onFix={fix}
              busy={busy}
              lang={lang}
              functions={functions}
              checkFormula={(expr, cols) => api.formulaCheck(expr, cols)}
            />
          ) : (
            <aside className="side">
              <div>
                <div className="label">{t.engine}</div>
                <dl className="kv">
                  <dt>DuckDB</dt><dd>{info?.duckdb ?? "…"}</dd>
                  <dt>{t.memory}</dt><dd>{info ? `${info.memory_limit_mb.toLocaleString(locale)} MB` : "…"}</dd>
                  <dt>{t.version}</dt><dd>{info?.app ?? "…"}</dd>
                </dl>
              </div>
              <UpdatePanel t={t} />
            </aside>
          )}
        </div>
      ) : (
      <div className="main dash-main">
        <Dashboard
          flow={flow}
          dash={dash}
          readyNodes={readyNodes}
          t={t}
          locale={locale}
          theme={theme}
          selected={chartSel}
          onSelect={setChartSel}
          onFilters={(filters) => setDash((d) => ({ ...d, filters }))}
          onPick={(c, v) => c.x && setDash((d) => ({ ...d, filters: toggleFilter(d.filters, c.x!, v, c.id, c.kind === "line" ? c.grain : null) }))}
          onAdd={addChart}
        />
        {selChart ? (
          <ChartInspector
            t={t}
            chart={selChart}
            nodes={chartNodes}
            columns={chartCols}
            onChange={(c) => setDash((d) => ({ ...d, charts: d.charts.map((x) => (x.id === c.id ? c : x)) }))}
            onKind={(k) => setDash((d) => ({ ...d, charts: d.charts.map((x) => (x.id === selChart.id ? { ...suggestChart(k, x.node, chartCols ?? [], x.id), size: x.size, title: x.title } : x)) }))}
            onMove={(step) => setDash((d) => moveChart(d, selChart.id, step))}
            onDelete={() => { setDash((d) => ({ charts: d.charts.filter((x) => x.id !== selChart.id), filters: d.filters.filter((f) => f.from_chart !== selChart.id) })); setChartSel(null); }}
          />
        ) : (
          <aside className="side">
            <div>
              <div className="label">{t.engine}</div>
              <dl className="kv">
                <dt>DuckDB</dt><dd>{info?.duckdb ?? "…"}</dd>
                <dt>{t.memory}</dt><dd>{info ? `${info.memory_limit_mb.toLocaleString(locale)} MB` : "…"}</dd>
                <dt>{t.version}</dt><dd>{info?.app ?? "…"}</dd>
              </dl>
            </div>
            <UpdatePanel t={t} />
          </aside>
        )}
      </div>
      )}
      <footer className="status">
        {error ? <span className="error" role="alert" title={error}>{friendlyError(error, t)}</span> : notice}
      </footer>
    </div>
  );
}
