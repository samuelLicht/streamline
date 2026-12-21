# Pruebas de concepto (fase 0)

Cada prueba responde una duda del plan antes de construir encima. Los resultados se anotan aquí con la fecha y el equipo donde se midieron.

| # | Prueba | Éxito si | Dónde se mide |
|---|---|---|---|
| 1 | DuckDB embebido en Tauri compila en Windows | instalador menor de 60 MB | CI de Windows (instalador) |
| 2 | CSV de 10 millones de filas con 4 GB para DuckDB | quitar duplicados, filtrar y agrupar sin cerrarse | CI de Windows y tu equipo (`poc/medir.ps1`) |
| 3 | Vista previa con LIMIT en un flujo de 6 nodos | menos de 1 s por nodo | igual que la 2, y en la app al tocar cada nodo |
| 4 | Tabla con TanStack Virtual y páginas desde Rust | desplazamiento fluido con 1 millón de filas | en la app: "Tabla completa" |
| 5 | Informe HTML con ECharts adentro | se abre sin internet | en la app: "Exportar informe HTML", y pruebas automáticas |
| 6 | PDF desde la ventana | se ve igual que la pantalla | en la app: "Imprimir a PDF" |
| 7 | DuckDB lee solo los archivos elegidos | no lee ni escribe fuera de la lista | pruebas automáticas (`crates/streamline-core/tests/sandbox.rs`) |

## Cómo correrlas en Windows
1. Instala la app desde el instalador del CI, o corre `pnpm tauri dev`.
2. Toca **Crear datos de prueba** (1 millón de filas), luego **Ejecutar flujo**, y revisa el tiempo de cada nodo abajo a la derecha de la vista previa.
3. Abre **Tabla completa** y baja rápido con la rueda y con la barra: no debería verse "cargando…" más de un instante.
4. **Exportar informe HTML**, desconecta el internet y abre el archivo.
5. **Imprimir a PDF** y elige "Guardar como PDF".
6. Para las pruebas 2 y 3 con el archivo grande: `./poc/medir.ps1` en PowerShell desde la carpeta del repositorio.

## Resultados

### 19 de diciembre de 2026 · servidor Linux de 4 núcleos y 15 GB, compilación de desarrollo
Archivo de 10 millones de filas (505 MB), DuckDB 2.0.1 con 4 GB de memoria.

| Prueba | Resultado |
|---|---|
| 2 · contar filas del archivo | 487 ms |
| 2 · quitar duplicados, filtrar, agrupar y ordenar | 1,25 s (1,20 s la segunda vez) |
| 3 · vista previa leyendo directo del CSV | 0,19 s (leer) a 1,56 s (quitar duplicados) |
| 4 · cargar el archivo en una tabla del motor | 1,08 s |
| 4 · página de 200 filas desde esa tabla | 11 a 13 ms, al inicio, al medio y al final |
| 7 · lectura limitada | pasa: no lee ni escribe fuera de la lista, y la lista no se puede ampliar |

Conclusión: las vistas previas que leen el CSV cada vez pasan de 1 s en los nodos que necesitan todo el archivo (quitar duplicados). Las páginas desde una tabla del motor tardan unos 12 ms. Por eso el nodo "Leer archivo" va a cargar el archivo una vez en una tabla y las vistas previas van a leer de ahí (decisión 012). Falta medir en Windows (CI y tu equipo).

### 19 de diciembre de 2026 · GitHub Actions windows-latest, compilación release
Mismo archivo de 10 millones de filas (505 MB) y 4 GB para DuckDB.

| Prueba | Resultado |
|---|---|
| 1 · instalador NSIS | STREAMLINE_0.0.1_x64-setup.exe, 12,4 MB (meta: menos de 60 MB) |
| 2 · contar filas del archivo | 1,65 s |
| 2 · quitar duplicados, filtrar, agrupar y ordenar | 2,74 s (4,52 s la segunda vez) |
| 3 · vista previa leyendo directo del CSV | 0,21 s (leer) a 4,46 s (quitar duplicados) |
| 4 · cargar el archivo en una tabla del motor | 3,03 s |
| 4 · página de 200 filas desde esa tabla | 4,7 a 5,1 ms |
| 7 · lectura limitada | pasa |

El servidor de GitHub es más lento que un equipo de escritorio, pero confirma la decisión 012: leer el CSV en cada vista previa es lento y las páginas desde una tabla son instantáneas. Compilar DuckDB en Windows sin caché tarda unos 42 minutos.

### 19 de diciembre de 2026 · equipo de escritorio con Windows (Ryzen 5 7600X, 32 GB)
Instalador del CI, app 0.0.1 en modo oscuro.

| Prueba | Resultado |
|---|---|
| 1 · instalar y abrir | funciona; DuckDB 2.0.1 responde |
| Crear datos de prueba (1 millón de filas) | 335 ms |
| 3 · vista previa del nodo "Ordenar" (flujo de 6 nodos sobre 1 millón de filas) | 186 ms |
| Modo oscuro y "El flujo como SQL" | se ven bien |

### 20 de diciembre de 2026 · servidor Linux de 4 núcleos, versión 0.1 (fase 1)
Mismo archivo de 10 millones de filas, ahora con la prueba 5 (semáforo de calidad).

| Prueba | Resultado |
|---|---|
| 4 · cargar el archivo en una tabla del motor | 0,83 s |
| 4 · página de 200 filas | 6 a 7 ms |
| 5 · semáforo de calidad, primera versión con `SUMMARIZE` | 4,0 s |
| 5 · semáforo de calidad, una sola pasada y muestra por bloques | 1,1 s |
| Datos de ejemplo en la app (1 millón de filas) | se crean y cargan en 0,75 s |
| SQL guardado desde la app, corrido en DuckDB 2.0.1 aparte | mismo resultado que la vista previa |

`SUMMARIZE` calcula cuartiles y desviaciones que el semáforo no usa. Cambiarlo por una consulta propia bajó la revisión de 4 s a 1,1 s (decisión 015, actualizada).

En GitHub Actions windows-latest (release), con el mismo archivo: cargar en tabla 2,3 s, semáforo de calidad 2,0 s, instalador STREAMLINE_0.1.0_x64-setup.exe de 12,45 MB.

### 21 de diciembre de 2026 · versión 0.2 (fase 2), servidor Linux
Pruebas automáticas: 29 del motor más 2 de lectura limitada, y 21 de la interfaz. Probado a mano en la app:

| Prueba | Resultado |
|---|---|
| Abrir un Excel con dos hojas y cambiar de hoja | carga en 24 a 35 ms; tipos bien (fecha como fecha) |
| Limpiar texto (quitar espacios, Primera Letra En Mayúscula) | "tunja " pasa a "Tunja" |
| Columna calculada con `SI([monto] > 100000, "alto", "normal")` | autocompleta columnas y funciones, marca errores en su lugar |
| Unir ventas con ciudades por "ciudad" | agrega el departamento sin repetir la columna |
| Apilar las dos hojas del Excel | 6 filas |
| Manejar vacíos con el promedio | llena el monto vacío |
| Guardar el resultado como Excel y leerlo de nuevo | mismas filas, fechas como fechas de Excel |
| Guardar el flujo, cerrar la app y abrirlo | vuelve a cargar los archivos y corre los 4 nodos |
| Modo oscuro e inglés | se ven bien |

En GitHub Actions windows-latest: las 31 pruebas del motor pasan, incluido Excel de ida y vuelta; instalador STREAMLINE_0.2.0_x64-setup.exe de 13,45 MB.

### 21 de diciembre de 2026 · versión 0.3 (fase 3), servidor Linux
Pruebas automáticas: 37 del motor y de lectura limitada, 2 del botón de actualizar y 28 de la interfaz. Probado a mano con el millón de ventas de ejemplo:

| Prueba | Resultado |
|---|---|
| Tablero de ejemplo, 7 gráficos | cada gráfico tarda de 11 a 34 ms |
| Tocar la barra "Tunja" | todos los gráficos se filtran; la barra queda resaltada |
| Tocar el punto de abril en las líneas | se suma el filtro por mes |
| Guardar el flujo con su tablero | el archivo guarda los 8 gráficos y el filtro |
| Buscar actualizaciones sin releases publicadas | avisa que todavía no hay versiones |
| Modo oscuro e inglés | se ven bien |
