# STREAMLINE

Limpia, transforma y visualiza datos grandes sin programar. Conectas nodos, ves el resultado al instante y cada flujo se puede leer como SQL. Todo corre en tu equipo, sin internet y gratis.

> Estado: **versión 0.1** (fase 1 lista). Ya puedes abrir CSV, JSON o Parquet, ver el semáforo de calidad, armar un flujo con 6 nodos (leer, elegir columnas, cambiar tipo, filtrar, quitar duplicados, agrupar y ordenar), ver la vista previa de cada paso y copiar o guardar el flujo como SQL. Siguen Excel, los demás nodos y guardar flujos (fase 2).

## Cómo se usa (0.1)
1. Abre un archivo o toca **Datos de ejemplo** para crear un millón de ventas inventadas.
2. Revisa el semáforo de calidad del archivo. Algunos avisos traen un botón **Arreglar** que agrega el nodo que lo corrige.
3. Agrega nodos desde la lista de la izquierda, o arrastra desde el punto derecho de un nodo hasta un espacio vacío y busca el que quieres.
4. Configura cada nodo a la derecha. La vista previa y el SQL se actualizan solos.
5. **Ejecutar flujo** prende el punto de estado de cada nodo: verde si funcionó, rojo si algo falló.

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
STREAMLINE is a local-first desktop app to clean, transform and visualize large datasets without code, using a node editor. Every flow can be read as SQL. Built with Tauri 2, DuckDB 2.0, React 19 and React Flow. Status: phase 1 (engine and first nodes).

## Licencia
MIT © 2026 Samuel Díaz
