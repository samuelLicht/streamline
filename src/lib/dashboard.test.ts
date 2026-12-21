import { describe, expect, it } from "vitest";
import type { Column } from "./api";
import { chartReady, emptyDashboard, moveChart, pruneDashboard, suggestChart, toggleFilter } from "./dashboard";

const cols: Column[] = [
  { name: "ciudad", data_type: "VARCHAR" },
  { name: "fecha", data_type: "DATE" },
  { name: "cantidad", data_type: "BIGINT" },
  { name: "total", data_type: "DOUBLE" },
];

describe("tablero", () => {
  it("sugiere columnas según el tipo de gráfico", () => {
    expect(suggestChart("bar", "n", cols, "g")).toMatchObject({ x: "ciudad", y: "total", agg: "sum" });
    expect(suggestChart("line", "n", cols, "g")).toMatchObject({ x: "fecha", grain: "month" });
    expect(suggestChart("scatter", "n", cols, "g")).toMatchObject({ x: "cantidad", y: "total" });
    expect(suggestChart("kpi", "n", cols, "g").size).toBe(1);
    expect(chartReady(suggestChart("histogram", "n", cols, "g"))).toBe(true);
    expect(chartReady(suggestChart("bar", "n", [{ name: "n", data_type: "BIGINT" }], "g"))).toBe(false);
  });
  it("un clic agrega el valor al filtro y otro clic lo quita", () => {
    let f = toggleFilter([], "ciudad", "Tunja", "g1");
    f = toggleFilter(f, "ciudad", "Cali", "g1");
    expect(f).toEqual([{ column: "ciudad", values: ["Tunja", "Cali"], grain: null, from_chart: "g1" }]);
    f = toggleFilter(toggleFilter(f, "ciudad", "Tunja", "g1"), "ciudad", "Cali", "g1");
    expect(f).toEqual([]);
  });
  it("mueve gráficos y limpia los de nodos borrados", () => {
    const d = { ...emptyDashboard(), charts: [suggestChart("kpi", "a", cols, "g1"), suggestChart("bar", "b", cols, "g2")] };
    expect(moveChart(d, "g2", -1).charts.map((c) => c.id)).toEqual(["g2", "g1"]);
    expect(moveChart(d, "g1", -1)).toBe(d);
    const p = pruneDashboard({ ...d, filters: [{ column: "ciudad", values: ["Tunja"], from_chart: "g2" }] }, new Set(["a"]));
    expect(p.charts.map((c) => c.id)).toEqual(["g1"]);
    expect(p.filters[0].from_chart).toBeNull();
  });
});
