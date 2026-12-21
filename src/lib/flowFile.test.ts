import { describe, expect, it } from "vitest";
import type { Flow } from "./api";
import { parseFlowFile, serializeFlow } from "./flowFile";

const flow: Flow = {
  nodes: [
    { id: "a", type: "read_file", path: "C:/datos/ventas.xlsx", format: "excel", source: "src_3", sheet: "Enero" },
    { id: "b", type: "read_file", path: "C:/datos/ciudades.csv", format: "csv", source: "src_4" },
    { id: "j", type: "join", kind: "left", left_on: "ciudad", right_on: "ciudad" },
  ],
  edges: [{ from: "a", to: "j", port: "left" }, { from: "b", to: "j", port: "right" }],
};

describe("archivo de flujo", () => {
  it("guarda y vuelve a abrir el flujo sin las tablas de la sesión", () => {
    const text = serializeFlow(flow, { a: { x: 1, y: 2 }, b: { x: 3, y: 4 }, j: { x: 5, y: 6 }, viejo: { x: 0, y: 0 } });
    expect(text).not.toContain("src_3");
    expect(text).not.toContain("viejo");
    const back = parseFlowFile(text)!;
    expect(back.flow.edges).toEqual(flow.edges);
    expect(back.flow.nodes[0]).toMatchObject({ type: "read_file", sheet: "Enero", source: null });
    expect(back.positions.j).toEqual({ x: 5, y: 6 });
  });
  it("rechaza archivos que no son flujos", () => {
    expect(parseFlowFile("hola")).toBeNull();
    expect(parseFlowFile(JSON.stringify({ app: "otra", version: 1, flow: { nodes: [], edges: [] } }))).toBeNull();
    expect(parseFlowFile(JSON.stringify({ app: "streamline", version: 1, flow: { nodes: [{ id: "x", type: "borrar_todo" }], edges: [] } }))).toBeNull();
    expect(parseFlowFile(JSON.stringify({ app: "streamline", version: 99, flow: { nodes: [], edges: [] } }))).toBeNull();
  });
  it("descarta conexiones a nodos que no existen", () => {
    const text = JSON.stringify({ app: "streamline", version: 1, flow: { nodes: [{ id: "a", type: "union" }], edges: [{ from: "zz", to: "a" }] } });
    expect(parseFlowFile(text)!.flow.edges).toEqual([]);
  });
});
