import { describe, expect, it } from "vitest";
import { formatCell, formatMs, isNumericType } from "./format";

describe("formato", () => {
  it("reconoce tipos numéricos de DuckDB", () => {
    expect(isNumericType("BIGINT")).toBe(true);
    expect(isNumericType("DECIMAL(18,2)")).toBe(true);
    expect(isNumericType("VARCHAR")).toBe(false);
  });
  it("muestra vacíos y números", () => {
    expect(formatCell(null, "es-CO")).toBe("∅");
    expect(formatCell(1234.5, "en-US")).toBe("1,234.5");
    expect(formatCell(2026, "es-CO")).toBe("2026");
    expect(formatCell(1000000, "en-US")).toBe("1,000,000");
  });
  it("tiempos legibles", () => {
    expect(formatMs(3.25, "en-US")).toBe("3.3 ms");
    expect(formatMs(2500, "en-US")).toBe("2.5 s");
  });
});
