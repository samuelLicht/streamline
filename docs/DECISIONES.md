# Decisiones

| # | Fecha | Decisión | Por qué |
|---|---|---|---|
| 001 | 2026-12-17 | Tauri 2 + React + TypeScript | Liviana frente a Java o Electron |
| 002 | 2026-12-17 | DuckDB como motor | SQL legible, procesa fuera de memoria, lee CSV, JSON y Parquet |
| 003 | 2026-12-17 | Cada nodo es una CTE | Una sola consulta, vista previa con LIMIT y "Ver el SQL" sin trabajo extra |
| 004 | 2026-12-17 | Estilo "Cuaderno claro" con modo oscuro, español e inglés | Cansa menos en sesiones largas; pensado para el portafolio |
| 005 | 2026-12-18 | DuckDB 2.0 LTS fijado en una versión exacta | Soporte hasta al menos octubre de 2027 |
| 006 | 2026-12-18 | TanStack Virtual en vez de Glide Data Grid | Glide solo acepta React 16 a 18 y su versión estable no avanza |
| 007 | 2026-12-18 | CodeMirror 6 + Lezer para el editor de fórmulas | Autocompletado y resaltado listos; la gramática se convierte en SQL seguro |
| 008 | 2026-12-18 | Estado por nodo y buscador al soltar una conexión | Ideas de KNIME y Orange |
| 009 | 2026-12-19 | Valores como literales escapados, no parámetros | El SQL que ve el usuario se puede copiar y correr tal cual; nombres y textos siempre escapados y probados contra inyección |
| 010 | 2026-12-19 | Lista de archivos permitidos en DuckDB y motor nuevo al agregar un archivo | DuckDB no deja cambiar la lista una vez cerrado el acceso externo |
| 011 | 2026-12-19 | CI con acciones de licencia MIT | `actions/cache` en vez de cachés con otras licencias |
| 012 | 2026-12-19 | "Leer archivo" carga el archivo una vez en una tabla del motor | Vista previa directa del CSV: hasta 1,56 s con 10 M filas; desde una tabla: 12 ms por página (prueba 3 y 4) |
