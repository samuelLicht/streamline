import { describe, expect, it } from "vitest";
import { buildReport, safeJson } from "./report";

const page = {
  columns: [{ name: "ciudad", data_type: "VARCHAR" }, { name: "total", data_type: "DOUBLE" }],
  rows: [["Tunja <b>", 10], ["</script><script>alert(1)</script>", 5]],
  offset: 0,
};

describe("informe HTML", () => {
  it("no carga nada de internet", () => {
    const html = buildReport({ title: "Prueba", page, chartLib: "window.echarts={}", labelCol: 0, valueCol: 1 });
    expect(html).not.toMatch(/(src|href)=["']https?:/);
    expect(html).toContain("default-src 'none'");
  });
  it("escapa el texto de los datos", () => {
    const html = buildReport({ title: "Prueba", page, chartLib: "", labelCol: 0, valueCol: 1 });
    expect(html).toContain("Tunja &lt;b&gt;");
    expect(html.match(/<\/script>/g)?.length).toBe(2);
  });
  it("safeJson no deja cerrar etiquetas", () => {
    expect(safeJson(["</script>"])).not.toContain("</");
  });
});
