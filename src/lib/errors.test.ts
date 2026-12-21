import { describe, expect, it } from "vitest";
import { friendlyError } from "./errors";
import { dicts } from "./i18n";

describe("friendlyError", () => {
  it("explica una columna que no existe", () => {
    const raw = 'error del motor: Binder Error: Referenced column "id_pedido" not found in FROM clause!';
    expect(friendlyError(raw, dicts.es)).toContain("«id_pedido»");
    expect(friendlyError(raw, dicts.en)).toContain("“id_pedido”");
  });

  it("deja el resto sin el prefijo técnico", () => {
    expect(friendlyError("error del motor: algo raro", dicts.es)).toBe("algo raro");
  });
});

describe("errores de configuración", () => {
  it("explica los errores de fórmula y de nodos mal configurados", () => {
    expect(friendlyError("el nodo f está mal configurado: la fórmula tiene un error (unexpected_end)", dicts.es)).toBe(dicts.es.errors.formula);
    expect(friendlyError("el nodo f está mal configurado: elige una columna", dicts.es)).toBe("Elige una columna.");
  });
});
