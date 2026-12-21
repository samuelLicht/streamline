import { BarChart, LineChart, ScatterChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";
import type { ChartKind, FilterValue, Grain, Page } from "../lib/api";
import { formatAxis, formatDateLabel } from "../lib/format";

echarts.use([BarChart, LineChart, ScatterChart, GridComponent, TooltipComponent, CanvasRenderer]);

/** Colores del tema actual, leídos de las variables CSS para seguir el modo claro u oscuro. */
function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => css.getPropertyValue(n).trim();
  return { accent: v("--accent"), text: v("--text"), text2: v("--text-2"), muted: v("--muted"), border: v("--border"), surface: v("--surface"), font: v("--font") || "sans-serif" };
}

interface Props {
  kind: ChartKind;
  page: Page;
  locale: string;
  theme: string;
  /** Valores elegidos por el filtro de este gráfico: esas barras quedan resaltadas. */
  selected: FilterValue[];
  onPick?: (value: FilterValue) => void;
  ariaLabel: string;
  grain?: Grain | null;
}

const fmt = (locale: string) => (v: unknown) =>
  typeof v === "number" ? v.toLocaleString(locale, { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 }) : String(v ?? "∅");

/** Barras, líneas, dispersión e histograma con ECharts. */
export function ChartView({ kind, page, locale, theme, selected, onPick, ariaLabel, grain }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!host.current) return;
    const c = echarts.init(host.current, undefined, { renderer: "canvas" });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(host.current);
    c.on("click", (e) => {
      const d = e.data as { raw?: FilterValue } | undefined;
      if (d && "raw" in d) pick.current?.(d.raw ?? null);
    });
    return () => { ro.disconnect(); c.dispose(); };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const p = palette();
    const f = fmt(locale);
    const ax = (v: unknown) => formatAxis(v, locale);
    const lbl = (v: unknown) => formatDateLabel(v, locale, grain);
    const rows = page.rows;
    const axis = {
      axisLine: { lineStyle: { color: p.border } },
      axisTick: { show: false },
      axisLabel: { color: p.text2, fontFamily: p.font, fontSize: 11, hideOverlap: true },
      splitLine: { lineStyle: { color: p.border, opacity: 0.6 } },
    };
    const tooltip = {
      backgroundColor: p.surface, borderColor: p.border, textStyle: { color: p.text, fontFamily: p.font, fontSize: 12 },
      confine: true,
    };
    const isSel = (v: unknown) => selected.length > 0 && selected.some((s) => s === v);
    const dim = selected.length > 0;
    let option: echarts.EChartsCoreOption;
    if (kind === "bar") {
      // Barras horizontales: las etiquetas largas se leen sin girarlas.
      const data = [...rows].reverse();
      option = {
        grid: { left: 8, right: 16, top: 8, bottom: 8, containLabel: true },
        tooltip: { ...tooltip, trigger: "item", formatter: (x: { name: string; value: number }) => `${x.name}<br/><b>${f(x.value)}</b>` },
        xAxis: { type: "value", ...axis, axisLabel: { ...axis.axisLabel, formatter: ax } },
        yAxis: { type: "category", data: data.map((r) => lbl(r[0])), ...axis, splitLine: { show: false } },
        series: [{
          type: "bar", barMaxWidth: 22, cursor: onPick ? "pointer" : "default",
          data: data.map((r) => ({
            value: r[1], raw: r[0] as FilterValue,
            itemStyle: { color: p.accent, opacity: dim && !isSel(r[0]) ? 0.35 : 1, borderRadius: [0, 4, 4, 0] },
          })),
        }],
      };
    } else if (kind === "line") {
      option = {
        grid: { left: 8, right: 16, top: 12, bottom: 8, containLabel: true },
        tooltip: { ...tooltip, trigger: "axis", axisPointer: { lineStyle: { color: p.muted } }, valueFormatter: f },
        xAxis: { type: "category", data: rows.map((r) => lbl(r[0])), boundaryGap: false, ...axis, splitLine: { show: false } },
        yAxis: { type: "value", ...axis, axisLabel: { ...axis.axisLabel, formatter: ax } },
        series: [{
          type: "line", showSymbol: rows.length < 60, symbolSize: 8, lineStyle: { width: 2, color: p.accent }, itemStyle: { color: p.accent },
          areaStyle: { color: p.accent, opacity: 0.08 }, cursor: onPick ? "pointer" : "default",
          data: rows.map((r) => ({ value: r[1], raw: r[0] as FilterValue, itemStyle: { opacity: dim && !isSel(r[0]) ? 0.35 : 1 } })),
        }],
      };
    } else if (kind === "scatter") {
      option = {
        grid: { left: 8, right: 16, top: 12, bottom: 8, containLabel: true },
        tooltip: { ...tooltip, trigger: "item", formatter: (x: { value: [number, number] }) => `${f(x.value[0])}, ${f(x.value[1])}` },
        xAxis: { type: "value", scale: true, ...axis, axisLabel: { ...axis.axisLabel, formatter: ax } },
        yAxis: { type: "value", scale: true, ...axis, axisLabel: { ...axis.axisLabel, formatter: ax } },
        series: [{ type: "scatter", symbolSize: 8, itemStyle: { color: p.accent, opacity: 0.7, borderColor: p.surface, borderWidth: 1 }, data: rows.map((r) => [r[0], r[1]]) }],
      };
    } else {
      // Histograma: barras pegadas, una por rango.
      option = {
        grid: { left: 8, right: 16, top: 12, bottom: 8, containLabel: true },
        tooltip: { ...tooltip, trigger: "item", formatter: (x: { data: { range: string; value: number } }) => `${x.data.range}<br/><b>${f(x.data.value)}</b>` },
        xAxis: { type: "category", data: rows.map((r) => ax(r[0])), ...axis, splitLine: { show: false } },
        yAxis: { type: "value", ...axis, axisLabel: { ...axis.axisLabel, formatter: ax } },
        series: [{
          type: "bar", barCategoryGap: "4%",
          data: rows.map((r) => ({ value: r[2], range: `${f(r[0])} – ${f(r[1])}`, itemStyle: { color: p.accent, borderRadius: [4, 4, 0, 0] } })),
        }],
      };
    }
    c.setOption(option, true);
  }, [kind, page, locale, theme, selected, onPick, grain]);

  return <div className="chart-canvas" ref={host} role="img" aria-label={ariaLabel} />;
}
