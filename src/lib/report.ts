import type { Page } from "./api";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** JSON seguro dentro de <script>: sin "</script>" ni comentarios HTML. */
export const safeJson = (v: unknown) =>
  JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");

/**
 * Informe HTML autocontenido (prueba 5): la tabla y un gráfico de barras.
 * Lleva la librería de gráficos adentro, así se abre sin internet.
 */
export function buildReport(opts: { title: string; page: Page; chartLib: string; labelCol: number; valueCol: number }): string {
  const { title, page, chartLib, labelCol, valueCol } = opts;
  const head = page.columns.map((c) => `<th>${esc(c.name)}</th>`).join("");
  const body = page.rows
    .map((r) => `<tr>${r.map((v) => `<td>${esc(v === null ? "∅" : String(v))}</td>`).join("")}</tr>`)
    .join("");
  const labels = page.rows.map((r) => String(r[labelCol] ?? ""));
  const values = page.rows.map((r) => Number(r[valueCol] ?? 0));
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>${esc(title)}</title>
<style>
body{margin:0;padding:32px;background:#f6f4ee;color:#1c1b18;font:15px/1.5 system-ui,sans-serif}
h1{font-size:22px;margin:0 0 16px}
#chart{height:320px;background:#fff;border:1px solid #dcd7cb;border-radius:8px;margin-bottom:20px}
table{border-collapse:collapse;background:#fff;border:1px solid #dcd7cb}
th,td{padding:6px 12px;border-bottom:1px solid #ece8de;text-align:left;font-variant-numeric:tabular-nums}
th{color:#55524a;font-weight:600}
</style></head><body>
<h1>${esc(title)}</h1>
<div id="chart" role="img" aria-label="${esc(title)}"></div>
<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
<script>${chartLib.replace(/<\/script/gi, "<\\/script")}</script>
<script>
var c=echarts.init(document.getElementById('chart'));
c.setOption({grid:{left:110,right:24,top:16,bottom:24},tooltip:{trigger:'axis',axisPointer:{type:'shadow'}},
xAxis:{type:'value',splitLine:{lineStyle:{color:'#ece8de'}}},
yAxis:{type:'category',inverse:true,data:${safeJson(labels)},axisTick:{show:false}},
series:[{type:'bar',data:${safeJson(values)},itemStyle:{color:'#0f6b5e',borderRadius:[0,4,4,0]},barMaxWidth:18}]});
</script></body></html>`;
}
