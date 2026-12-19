# STREAMLINE

Limpia, transforma y visualiza datos grandes sin programar. Conectas nodos, ves el resultado al instante y cada flujo se puede leer como SQL. Todo corre en tu equipo, sin internet y gratis.

> Estado: **fase 0** (base y pruebas de concepto). Todavía no es una app para usar a diario.

## Qué va a hacer la versión 1
- Leer CSV, Excel, JSON y Parquet, aunque tengan millones de filas.
- 12 nodos para limpiar y transformar: elegir columnas, cambiar tipos, filtrar, quitar duplicados, manejar vacíos, limpiar texto, columnas calculadas, agrupar, unir, apilar, ordenar y exportar.
- **Ver el SQL:** cada flujo se muestra como SQL legible.
- Semáforo de calidad por columna al importar.
- Gráficos, tablero con filtros e informes en HTML y PDF.
- Español e inglés, modo claro y oscuro.

## Cómo está hecho
| Parte | Tecnología |
|---|---|
| App de escritorio | Tauri 2 (Rust) |
| Motor de datos | DuckDB 2.0 LTS embebido |
| Interfaz | React 19, TypeScript, Vite |
| Editor de nodos | React Flow |
| Tabla | TanStack Virtual (solo pide al motor las filas visibles) |
| Gráficos | Apache ECharts |

Cada nodo se traduce a una parte de una consulta SQL (`WITH ... AS`). El flujo entero es una sola consulta que DuckDB optimiza, y la vista previa de un nodo es la misma consulta con `LIMIT`.

## Desarrollo
Requisitos: Rust estable, Node 22 y pnpm. En Windows, además, las herramientas de compilación de C++ de Visual Studio (Build Tools) y WebView2, que ya viene con Windows 11.

```bash
pnpm install
pnpm tauri dev        # abre la app
cargo test -p streamline-core
pnpm test
```

La primera compilación tarda varios minutos porque compila DuckDB.

## Documentación
- [Plan de la versión 1](docs/PLAN.md)
- [Pruebas de concepto](docs/PRUEBAS.md)
- [Decisiones](docs/DECISIONES.md)

## English
STREAMLINE is a local-first desktop app to clean, transform and visualize large datasets without code, using a node editor. Every flow can be read as SQL. Built with Tauri 2, DuckDB 2.0, React 19 and React Flow. Status: phase 0 (foundations and proofs of concept).

## Licencia
MIT © 2026 Samuel Díaz
