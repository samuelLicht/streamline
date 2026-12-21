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

import { formatAxis, formatDateLabel, formatKpi } from "./format";

describe("formatos del tablero", () => {
  it("acorta números grandes en ejes y cifras", () => {
    expect(formatAxis(8_300_000_000, "en-US")).toBe("8.3B");
    expect(formatAxis(1500, "en-US")).toBe("1,500");
    expect(formatKpi(328_556, "es-CO")).toBe("328.556");
    expect(formatKpi(82_611_711_763, "en-US")).toBe("82.6 billion");
  });
  it("muestra fechas según cómo se agruparon", () => {
    expect(formatDateLabel("2026-01-01 00:00:00", "en-US", "month")).toBe("Jan 2026");
    expect(formatDateLabel("2026-01-01", "en-US", "year")).toBe("2026");
    expect(formatDateLabel("Tunja", "en-US", "month")).toBe("Tunja");
  });
});
