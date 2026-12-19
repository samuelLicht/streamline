# STREAMLINE · plan de la versión 1

Fecha: 17 de diciembre de 2026, actualizado el 19 de diciembre de 2026. Estado: aprobado el 18 de diciembre de 2026, con los cambios de docs/DECISIONES.md (005 a 008).
Leyenda: [V] verificado en npm, crates.io o la fuente citada; [H] hipótesis; [PoC] se decide con una prueba.

## 1. Qué es la v1
App de escritorio para Windows que deja a alguien que no programa leer un archivo grande, limpiarlo y transformarlo con nodos, ver el resultado al instante y sacar un tablero o informe. Todo en el equipo, sin internet y gratis.

Detalle propio: **"Ver el SQL"**. Cada flujo se ve en vivo como SQL legible y se puede exportar. Al importar, un **semáforo de calidad** por columna (vacíos, duplicados, tipos mezclados, formatos distintos) ofrece crear el nodo que lo arregla.

### Entra
- Fuentes: CSV, Excel (.xlsx), JSON y Parquet.
- 12 nodos: leer archivo; elegir y renombrar columnas, cambiar tipo, filtrar filas, quitar duplicados, manejar vacíos, limpiar texto; columna calculada (editor guiado en español), agrupar y resumir, unir tablas, apilar tablas, ordenar; exportar a CSV, Excel o Parquet.
- Vista previa en cada nodo y "El flujo como SQL".
- Flujos guardados como archivo `.streamline`, que se vuelven a correr sobre un archivo nuevo del mismo formato.
- Seis gráficos: barras, líneas, dispersión, histograma, cifra clave y tabla resumen.
- Tablero en cuadrícula con filtros que cambian todos los gráficos.
- Informe como HTML interactivo autocontenido y como PDF.
- Datos abiertos de demo para ver un flujo completo con un clic.
- Estilo "Cuaderno claro" más versión oscura ajustada a mano. Español e inglés.

### Queda para después
Bases de datos (SQLite, PostgreSQL, MySQL), carpeta vigilada, más gráficos (mapas, cajas, calor), demo web en el navegador, firma del instalador, asistente con IA local.

### Lista cuando
- Abre y hace el flujo de demo completo en un portátil de 8 GB sin tarjeta gráfica.
- Un CSV grande (meta: 10 millones de filas [H]) se filtra y agrupa sin cerrarse la app, aunque no quepa en RAM.
- Las vistas previas responden en menos de 1 s con muestra [H, PoC].
- CI en verde en Windows y README con capturas y video.

## 2. Arquitectura
```
Interfaz (React 19 + TypeScript + Vite)
  React Flow (lienzo de nodos) · TanStack Virtual (tablas) · ECharts (gráficos)
  react-grid-layout (tablero) · Zustand (estado) · i18next (ES/EN)
        │  comandos Tauri (JSON), resultados en Arrow
Núcleo en Rust (Tauri 2)
  compilador: grafo de nodos → SQL (una CTE por nodo)
  motor: DuckDB embebido (lee archivos, usa disco si no cabe en RAM)
  perfil de calidad · exportadores (CSV, Parquet, Excel con rust_xlsxwriter)
  lector de Excel con calamine · informes HTML/PDF
```
- Cada nodo produce una vista SQL a partir de las anteriores. Ejecutar todo es una sola consulta y la vista previa es la misma con `LIMIT`. Eso hace posible "Ver el SQL" sin trabajo extra.
- La tabla pide páginas al motor, nunca todas las filas.
- Los gráficos reciben datos ya agrupados o muestreados por DuckDB.
- Las consultas largas se pueden cancelar y muestran progreso.
- Límite de memoria de DuckDB según el equipo, y carpeta temporal para lo que no quepa [PoC].
- El editor de fórmulas usa CodeMirror 6 con su propia gramática Lezer, que se convierte en un árbol y luego en SQL. El texto del usuario nunca se pega directo en el SQL.
- Archivo `.streamline`: JSON con versión de esquema, nodos, conexiones, tablero y rutas relativas.

## 3. Seguridad y privacidad
- Nombres de columnas siempre entre comillas escapadas y valores como parámetros.
- DuckDB sin instalar extensiones solas y con lectura limitada a los archivos que el usuario elige [H, PoC: `allowed_directories`].
- Sin telemetría y sin red. El informe HTML lleva todo adentro y no carga nada de internet.
- Los archivos importados son datos no confiables: el texto se escapa en tablas, gráficos e informes.

## 4. Pruebas de concepto (fase 0)
| # | Prueba | Éxito si |
|---|---|---|
| 1 | DuckDB embebido en Tauri compila en Windows y en CI | instalador menor de 60 MB [H] |
| 2 | CSV de 10 M filas con límite de 4 GB de RAM | filtra y agrupa sin cerrarse |
| 3 | Vista previa con LIMIT sobre un flujo de 6 nodos | menos de 1 s |
| 4 | Tabla con TanStack Virtual y páginas desde Rust | desplazamiento fluido en 1 M filas |
| 5 | Informe HTML con ECharts incrustado | se abre sin conexión |
| 6 | PDF desde la webview o con typst | se ve igual que el tablero |
| 7 | Lectura limitada de archivos en DuckDB | no puede leer fuera de lo elegido |

## 5. Fases
Cada fase funciona sola y cierra con CI en verde y una prueba en un equipo Windows real.

| Fase | Qué incluye | Al cerrar se ve |
|---|---|---|
| 0 · Base | Repo público con MIT, CI en Windows, pruebas de concepto 1 a 7 | Ventana vacía con DuckDB respondiendo y los números de las pruebas |
| 1 · Motor | Leer archivo, vista previa, semáforo de calidad, 4 nodos de limpieza, "Ver el SQL" | Se limpia un CSV real y se ve su SQL |
| 2 · Nodos | Los 8 nodos restantes, editor de fórmulas, guardar, abrir y volver a correr flujos, exportar | Un flujo completo guardado y repetido sobre otro archivo |
| 3 · Tablero | Seis gráficos y tablero con filtros cruzados | Tablero del flujo de demo |
| 4 · Identidad | Estilo final, modo oscuro, ES/EN, estados vacíos y de error, informes HTML y PDF, datos de demo | La app terminada en los dos idiomas |
| 5 · Entrega | Prueba en 8 GB, instalador en Releases, README con capturas y video | Versión 1.0 descargable |


## 6. Licencias y costo cero
Todo verificado hoy en npm o crates.io salvo lo marcado.

| Pieza | Licencia |
|---|---|
| Tauri 2.13, plugins dialog y fs, CLI | Apache-2.0 o MIT [V] |
| React 19, Vite, Zustand, i18next, react-i18next | MIT [V] |
| TypeScript | Apache-2.0 [V] |
| React Flow (@xyflow/react) | MIT [V] (sin React Flow Pro, que es de pago) |
| dagre (acomodo automático) | MIT [V] (elkjs descartado: EPL/GPL) |
| TanStack Virtual | MIT [V] |
| react-grid-layout | MIT [V] |
| Apache ECharts | Apache-2.0 [V] |
| CodeMirror 6 y Lezer (fórmulas) | MIT [V] |
| DuckDB 2.0 LTS (crate duckdb 1.20001.0) | MIT [V] |
| arrow, parquet | Apache-2.0 [V] |
| calamine | MIT [V] |
| rust_xlsxwriter | MIT o Apache-2.0 [V] |
| typst | Apache-2.0 [V] |
| serde_json, thiserror | MIT o Apache-2.0 [V] |
| Vitest | MIT [V] |
| Playwright | Apache-2.0 [V] |
| IBM Plex Sans y Mono (@fontsource) | OFL-1.1 [V] |
| Datos de demo | por elegir y verificar en la fase 4 [H] |

Servicios: GitHub (repo público, Actions en Windows y Releases), todo gratis [H, se confirma en la fase 0]. Ninguna API, prueba gratuita ni cuenta nueva.

## 7. Decisiones (resumen de la entrevista)
1. Para alguien que no programa. 2. Versión pequeña, 12 nodos. 3. "Ver el SQL" + semáforo de calidad. 4. CSV, Excel, JSON y Parquet. 5. Editor de fórmulas guiado. 6. Flujos reutilizables. 7. Seis gráficos. 8. Tablero con filtros. 9. Informe HTML y PDF. 10. Datos de demo. 11. Cuaderno claro. 12. Modo oscuro. 13. ES/EN. 14. Repo público MIT. 15. Funciona en 8 GB sin GPU. 16. Capturas y video. 17. Instalador sin firma.
