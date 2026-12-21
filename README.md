# STREAMLINE

Limpia, transforma y visualiza datos grandes sin programar. Conectas nodos, ves el resultado al instante y cada flujo se puede leer como SQL. Todo corre en tu equipo, sin internet y gratis.

> Estado: **versión 0.3** (fase 3 lista). Ya están los 12 nodos, Excel, el editor de fórmulas, los flujos en archivo y el tablero con seis gráficos y filtros cruzados. Sigue el estilo final, los informes y los estados vacíos (fase 4).

## Cómo se usa (0.2)
1. Abre un archivo (CSV, Excel, JSON o Parquet) o toca **Datos de ejemplo**. En un Excel con varias hojas eliges la hoja en el panel derecho.
2. Revisa el semáforo de calidad. Algunos avisos traen un botón **Arreglar** que agrega el nodo que lo corrige.
3. Agrega nodos desde la lista de la izquierda, o arrastra desde el punto derecho de un nodo hasta un espacio vacío y busca el que quieres.
4. Configura cada nodo a la derecha. La vista previa y el SQL se actualizan solos.
5. **Unir tablas** tiene dos entradas: arriba la tabla principal y abajo la que se agrega. **Apilar tablas** acepta varias.
6. **Guardar archivo** escribe el resultado en CSV, Excel, Parquet o JSON.
7. **Guardar flujo** y **Abrir flujo** guardan el trabajo para repetirlo con otros datos.
8. **Tablero** muestra gráficos de cualquier nodo. Al tocar una barra, un punto o una fila, todo el tablero se filtra.

## Instalar y actualizar
Baja el instalador `STREAMLINE_x.y.z_x64-setup.exe` de la [última versión](https://github.com/samuelLicht/streamline/releases/latest). Después, la app se actualiza sola desde **Buscar actualizaciones** en el panel derecho: baja la versión nueva, revisa su huella SHA-256 y la instala. Solo se conecta a internet cuando tocas ese botón.

Para publicar una versión: sube la versión en `package.json`, `Cargo.toml` y `src-tauri/tauri.conf.json` y agrega su sección en `docs/CAMBIOS.md`. Después, en GitHub, ve a **Releases** y luego **Draft a new release**, crea la etiqueta `vX.Y.Z` y publícala. GitHub Actions compila el instalador, lo sube a esa release con su huella y, si la dejaste sin texto, le pone las notas de `docs/CAMBIOS.md`.

## Fórmulas
Las columnas calculadas usan fórmulas parecidas a las de una hoja de cálculo, en español o en inglés:

```
SI([monto] > 100000, "alto", "normal")
REDONDEAR([total] / [cantidad], 2)
[nombre] & " " & [apellido]
DIAS_ENTRE([fecha_pedido], HOY())
```

El editor colorea la fórmula, sugiere columnas al escribir `[` y marca el error en su lugar. La fórmula se traduce a SQL desde un árbol, nunca pegando el texto, así que no puede colar SQL propio.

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
| Editor de fórmulas | CodeMirror 6 |
| Excel | calamine (leer) y rust_xlsxwriter (escribir) |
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
