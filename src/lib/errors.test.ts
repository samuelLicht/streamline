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
