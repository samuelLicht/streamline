import { save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import chartLib from "echarts/dist/echarts.min.js?raw";
import { DataGrid } from "./components/DataGrid";
import { FlowCanvas, type NodeState } from "./components/FlowCanvas";
import { api, inTauri, type EngineInfo, type Flow, type Generated, type Page } from "./lib/api";
import { formatMs } from "./lib/format";
import { dicts, localeOf, type Lang } from "./lib/i18n";
import { buildReport } from "./lib/report";

const DEMO_ROWS = 1_000_000;

export function App() {
  const [lang, setLang] = useState<Lang>("es");
  const [theme, setTheme] = useState<"light" | "dark">(
    window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  );
  const t = dicts[lang];
  const locale = localeOf(lang);
  const [info, setInfo] = useState<EngineInfo | null>(null);
  const [data, setData] = useState<Generated | null>(null);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sql, setSql] = useState("");
  const [preview, setPreview] = useState<{ page: Page; millis: number } | null>(null);
  const [states, setStates] = useState<Record<string, NodeState>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pageMs, setPageMs] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [tableCols, setTableCols] = useState<Page["columns"]>([]);
  const [view, setView] = useState<"preview" | "table">("preview");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    if (inTauri()) api.engineInfo().then(setInfo).catch((e) => setError(String(e)));
  }, []);

  const titles = useMemo<Record<string, [string, string]>>(
    () =>
      lang === "es"
        ? {
            leer: ["Leer archivo", data ? `ventas_demo · ${data.rows.toLocaleString(locale)}` : "ventas_demo.csv"],
            dup: ["Quitar duplicados", "por id_pedido"],
            filtro: ["Filtrar filas", "anio = 2026"],
            cols: ["Elegir columnas", "ciudad, total → total_cop"],
            agrupar: ["Agrupar y resumir", "por ciudad"],
            orden: ["Ordenar", "total_cop ↓"],
          }
        : {
            leer: ["Read file", data ? `ventas_demo · ${data.rows.toLocaleString(locale)}` : "ventas_demo.csv"],
            dup: ["Remove duplicates", "by id_pedido"],
            filtro: ["Filter rows", "anio = 2026"],
            cols: ["Choose columns", "ciudad, total → total_cop"],
            agrupar: ["Group and summarize", "by ciudad"],
            orden: ["Sort", "total_cop ↓"],
          },
    [lang, data, locale],
  );

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const g = await api.demoGenerate(DEMO_ROWS);
      setData(g);
      setFlow(await api.demoFlow(g.path));
      const first = await api.tablePage(0, 1);
      setTotal(first.data.total);
      setTableCols(first.data.page.columns);
      setNotice(`${t.dataset}: ${g.rows.toLocaleString(locale)} ${t.rows} · ${formatMs(g.millis, locale)}`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const select = useCallback(
    async (id: string) => {
      if (!flow) return;
      setSelected(id);
      setView("preview");
      setError(null);
      try {
        setSql(await api.flowSql(flow, id));
        const r = await api.flowPage(flow, id, 0, 100);
        setPreview({ page: r.data, millis: r.millis });
        setStates((s) => ({ ...s, [id]: "ok" }));
      } catch (e) {
        setStates((s) => ({ ...s, [id]: "error" }));
        setError(String(e));
      }
    },
    [flow],
  );

  const runAll = async () => {
    if (!flow) return;
    for (const n of flow.nodes) await select(n.id);
  };

  const exportHtml = async () => {
    if (!flow) return;
    const r = await api.flowPage(flow, "orden", 0, 50);
    const html = buildReport({ title: lang === "es" ? "Ventas por ciudad (datos de prueba)" : "Sales by city (test data)", page: r.data, chartLib, labelCol: 0, valueCol: 2 });
    const path = await save({ defaultPath: "informe-streamline.html", filters: [{ name: "HTML", extensions: ["html"] }] });
    if (path) {
      await api.saveTextFile(path, html);
      setNotice(`${t.saved} ${path}`);
    }
  };

  const fetchTable = useCallback(async (offset: number, limit: number) => (await api.tablePage(offset, limit)).data.page.rows, []);
  const fetchPreview = useCallback(async (offset: number, limit: number) => (preview?.page.rows ?? []).slice(offset, offset + limit), [preview]);

  if (!inTauri()) {
    return <div style={{ padding: 32 }}>{t.notInApp}</div>;
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">STREAMLINE</div>
        <div className="file">{t.phase}</div>
        <div className="spacer" />
        <button className="btn" onClick={() => setLang(lang === "es" ? "en" : "es")}>{t.language}</button>
        <button className="btn" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={t.theme}>
          {theme === "light" ? t.dark : t.light}
        </button>
        <button className="btn" onClick={exportHtml} disabled={!flow}>{t.exportHtml}</button>
        <button className="btn" onClick={() => window.print()} disabled={!flow}>{t.printPdf}</button>
        {flow ? (
          <button className="btn primary" onClick={runAll}>{t.run}</button>
        ) : (
          <button className="btn primary" onClick={generate} disabled={busy}>{busy ? t.generating : t.generate}</button>
        )}
      </header>

      <div className="main">
        <div className="work">
          <div className="canvas">
            {flow ? (
              <FlowCanvas flow={flow} titles={titles} catLabels={{ in: t.in, clean: t.clean, tx: t.tx, out: t.out }} states={states} selected={selected} onSelect={select} />
            ) : (
              <div style={{ padding: 24, color: "var(--text-2)" }}>{t.noData}</div>
            )}
          </div>
          <div className="bottom">
            <section className="panel" aria-label={view === "preview" ? t.preview : t.table}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button className={`btn${view === "preview" ? " primary" : ""}`} onClick={() => setView("preview")}>{t.preview}</button>
                <button className={`btn${view === "table" ? " primary" : ""}`} onClick={() => setView("table")} disabled={!data}>{t.table}</button>
                <span className="spacer" />
                <span className="meta">
                  {view === "preview" && preview ? `${preview.page.rows.length} ${t.rows} · ${formatMs(preview.millis, locale)}` : null}
                  {view === "table" && pageMs !== null ? `${total.toLocaleString(locale)} ${t.rows} · ${formatMs(pageMs, locale)}` : null}
                </span>
              </div>
              {view === "preview" ? (
                preview ? (
                  <DataGrid total={preview.page.rows.length} columns={preview.page.columns} fetchPage={fetchPreview} locale={locale} loadingText={t.loading} />
                ) : (
                  <div className="meta">{t.selectNode}</div>
                )
              ) : (
                <DataGrid total={total} columns={tableCols} fetchPage={fetchTable} locale={locale} loadingText={t.loading} onPageTime={setPageMs} />
              )}
            </section>
            <section className="panel" aria-label={t.sql}>
              <h2>{t.sql}</h2>
              <pre className="sql">{sql}</pre>
            </section>
          </div>
        </div>
        <aside className="side">
          <div>
            <div className="label">{t.engine}</div>
            <dl className="kv">
              <dt>DuckDB</dt><dd>{info?.duckdb ?? "…"}</dd>
              <dt>{t.memory}</dt><dd>{info ? `${info.memory_limit_mb.toLocaleString(locale)} MB` : "…"}</dd>
              <dt>{t.version}</dt><dd>{info?.app ?? "…"}</dd>
            </dl>
          </div>
          {data && (
            <div>
              <div className="label">{t.dataset}</div>
              <dl className="kv">
                <dt>{t.rows}</dt><dd>{data.rows.toLocaleString(locale)}</dd>
                <dt>MB</dt><dd>{data.megabytes.toLocaleString(locale, { maximumFractionDigits: 0 })}</dd>
              </dl>
            </div>
          )}
          {error && <div className="error" role="alert">{error}</div>}
        </aside>
      </div>
      <footer className="status">{notice}</footer>
    </div>
  );
}
