import { describe, expect, it } from "vitest";
import type { Flow } from "./api";
import { addNode, connect, descendants, inputOf, isConfigured, removeNode } from "./flowModel";

const empty: Flow = { nodes: [], edges: [] };

describe("modelo del flujo", () => {
  it("agrega un nodo conectado al anterior", () => {
    const a = addNode(empty, "read_file", null);
    const b = addNode(a.flow, "filter", a.id);
    expect(inputOf(b.flow, b.id)).toBe(a.id);
  });
  it("cada nodo tiene una sola entrada", () => {
    const a = addNode(empty, "read_file", null);
    const a2 = addNode(a.flow, "read_file", null);
    const b = addNode(a2.flow, "filter", a.id);
    const f = connect(b.flow, a2.id, b.id);
    expect(f.edges.filter((e) => e.to === b.id)).toEqual([{ from: a2.id, to: b.id }]);
  });
  it("no deja crear ciclos ni entradas a 'Leer archivo'", () => {
    const a = addNode(empty, "read_file", null);
    const b = addNode(a.flow, "filter", a.id);
    const c = addNode(b.flow, "sort", b.id);
    expect(connect(c.flow, c.id, b.id)).toBe(c.flow);
    expect(connect(c.flow, b.id, a.id)).toBe(c.flow);
  });
  it("borrar un nodo quita sus conexiones", () => {
    const a = addNode(empty, "read_file", null);
    const b = addNode(a.flow, "filter", a.id);
    const f = removeNode(b.flow, a.id);
    expect(f.edges).toEqual([]);
    expect(descendants(b.flow, a.id).has(b.id)).toBe(true);
  });
  it("sabe cuándo un nodo está configurado", () => {
    expect(isConfigured({ type: "filter", column: "x", op: "eq", value: "" })).toBe(false);
    expect(isConfigured({ type: "filter", column: "x", op: "is_null" })).toBe(true);
    expect(isConfigured({ type: "remove_duplicates", columns: [] })).toBe(true);
    expect(isConfigured({ type: "read_file", path: "a.csv", format: "csv", source: null })).toBe(false);
  });
});

import { ancestors, insertAfter } from "./flowModel";

describe("insertar en medio", () => {
  it("el nodo nuevo queda entre el anterior y sus salidas", () => {
    const a = addNode(empty, "read_file", null);
    const b = addNode(a.flow, "sort", a.id);
    const r = insertAfter(b.flow, { type: "remove_duplicates", columns: [] }, a.id);
    expect(inputOf(r.flow, r.id)).toBe(a.id);
    expect(inputOf(r.flow, b.id)).toBe(r.id);
    expect(ancestors(r.flow, b.id)).toEqual([b.id, r.id, a.id]);
  });
});

import { hasInputs, inputAt, inputsOf, isReady, updateNode } from "./flowModel";

describe("nodos con dos entradas", () => {
  const two = () => {
    const a = addNode(empty, "read_file", null);
    const b = addNode(a.flow, "read_file", null);
    const j = addNode(b.flow, "join", null);
    return { a: a.id, b: b.id, j: j.id, flow: j.flow };
  };
  it("'Unir tablas' llena izquierda y luego derecha", () => {
    const { a, b, j, flow } = two();
    let f = connect(flow, a, j);
    f = connect(f, b, j);
    expect(inputAt(f, j, "left")).toBe(a);
    expect(inputAt(f, j, "right")).toBe(b);
    // Conectar otra vez a la derecha reemplaza solo esa entrada.
    f = connect(f, a, j, "right");
    expect(inputAt(f, j, "right")).toBe(a);
    expect(inputAt(f, j, "left")).toBeNull();
  });
  it("'Apilar' acepta varias entradas sin repetir", () => {
    const a = addNode(empty, "read_file", null);
    const b = addNode(a.flow, "read_file", null);
    const u = addNode(b.flow, "union", null);
    let f = connect(connect(u.flow, a.id, u.id), b.id, u.id);
    f = connect(f, a.id, u.id);
    expect(inputsOf(f, u.id)).toEqual([a.id, b.id]);
    expect(hasInputs(f, f.nodes.find((n) => n.id === u.id)!)).toBe(true);
  });
  it("un nodo está listo solo con todo lo anterior listo", () => {
    const { a, b, j, flow } = two();
    let f = connect(connect(flow, a, j), b, j);
    f = updateNode(f, a, { type: "read_file", path: "a.csv", format: "csv", source: "src_1" });
    f = updateNode(f, j, { type: "join", kind: "left", left_on: "id", right_on: "id" });
    expect(isReady(f, j)).toBe(false);
    f = updateNode(f, b, { type: "read_file", path: "b.csv", format: "csv", source: "src_2" });
    expect(isReady(f, j)).toBe(true);
    expect(ancestors(f, j).sort()).toEqual([a, b, j].sort());
  });
});
