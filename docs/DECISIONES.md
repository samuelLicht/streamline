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
| 013 | 2026-12-20 | Cada archivo se lee con un motor aparte que solo puede abrir ese archivo y deja una copia Parquet en la carpeta de trabajo; el motor principal la carga en una tabla | Mantiene cerrado el acceso a archivos del motor principal (010) sin tener que reabrirlo, y cumple la 012 |
| 014 | 2026-12-20 | Dos modos de SQL: el que ve el usuario lee la ruta real del archivo; el que corre la app lee la tabla cargada | "Ver el SQL" se puede copiar y correr en cualquier DuckDB, y la app no relee el archivo |
| 015 | 2026-12-20 | Semáforo de calidad con una sola consulta (vacíos, mínimo, máximo y valores distintos aproximados por columna) más revisiones de texto sobre una muestra por bloques de unas 200 000 filas | Con 10 M filas tarda 1,1 s; con `SUMMARIZE` tardaba 4 s porque calcula cuartiles que no se usan |

| 016 | 2026-12-20 | Los errores del motor se muestran en palabras simples y el texto técnico queda al pasar el cursor | La app es para gente que no programa; un "Binder Error" no le dice qué arreglar |
| 017 | 2026-12-21 | Lenguaje de fórmulas propio que se lee en Rust y se traduce a SQL desde un árbol, con funciones en español e inglés | El texto del usuario nunca entra al SQL: solo funciones de una lista, columnas entre comillas y textos escapados |
| 018 | 2026-12-21 | Excel se lee con calamine (pasa la hoja a CSV en la carpeta de trabajo) y se escribe con rust_xlsxwriter | La extensión de Excel de DuckDB se descarga de internet y la app no descarga nada; las dos librerías son MIT |
| 019 | 2026-12-21 | "Guardar archivo" usa un motor aparte que solo puede tocar la copia y el archivo de destino, y solo escribe la extensión del formato elegido | Mantiene cerrado el acceso a archivos del motor principal (010) |
| 020 | 2026-12-21 | Las conexiones guardan su entrada ("left" o "right") para "Unir tablas"; "Apilar" junta columnas por nombre | El orden de las tablas importa al unir; al apilar, columnas en otro orden no deben mezclarse |
| 021 | 2026-12-21 | El editor de fórmulas colorea con un `StreamLanguage` de CodeMirror en vez de una gramática Lezer compilada | El que valida es el motor; el editor solo necesita colores y no suma un paso de compilación |
| 022 | 2026-12-21 | Tablero en una cuadrícula CSS de 4 columnas, con ancho por gráfico y botones para moverlos, en vez de react-grid-layout | Hace lo que pide la v1 sin otra dependencia, y se usa con teclado |
| 023 | 2026-12-21 | Los gráficos piden a DuckDB los datos ya agrupados; la dispersión usa una muestra fija de 2.000 puntos | La interfaz nunca recibe millones de filas; la muestra es la misma cada vez |
| 024 | 2026-12-21 | Filtro cruzado: un clic agrega el valor a un filtro que se aplica a todos los gráficos cuyo nodo tenga esa columna, menos al gráfico que lo creó | Así se sigue viendo qué barra está elegida y se puede elegir más de una |
| 025 | 2026-12-21 | Actualizaciones sin llave: el botón lee la última release de GitHub, baja el instalador, revisa su huella SHA-256 y lo abre en modo pasivo | Así lo eligió el autor; no hay llave que cuidar. La huella detecta descargas dañadas, pero no protege si alguien entra a la cuenta de GitHub |
| 026 | 2026-12-21 | Las descargas usan los certificados del sistema (rustls-platform-verifier) | Funciona también en redes que revisan el tráfico con su propio certificado |
