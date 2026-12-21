//! Modelo de un flujo: nodos conectados que se traducen a SQL.
//!
//! Cada nodo se convierte en una CTE (`WITH nombre AS (...)`) que lee de la
//! CTE de su nodo anterior. Así el flujo completo es una sola consulta que
//! DuckDB optimiza de punta a punta, y la vista previa es la misma consulta
//! con `LIMIT`.

use crate::sql::{ident, literal, string, Value};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum FileFormat {
    Csv,
    Parquet,
    Json,
    Excel,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum FilterOp {
    Eq,
    Ne,
    Gt,
    Ge,
    Lt,
    Le,
    Contains,
    IsNull,
    NotNull,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ColumnPick {
    pub name: String,
    #[serde(default)]
    pub rename: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum AggFn {
    Count,
    Sum,
    Avg,
    Min,
    Max,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Aggregate {
    pub func: AggFn,
    /// Columna a resumir. `None` solo vale para `count` (cuenta filas).
    #[serde(default)]
    pub column: Option<String>,
    pub alias: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SortKey {
    pub column: String,
    #[serde(default)]
    pub descending: bool,
}

/// Tipo al que convierte el nodo "Cambiar tipo".
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum TargetType {
    Text,
    Integer,
    Decimal,
    Date,
    Timestamp,
    Boolean,
}

impl TargetType {
    pub fn sql(self) -> &'static str {
        match self {
            TargetType::Text => "VARCHAR",
            TargetType::Integer => "BIGINT",
            TargetType::Decimal => "DOUBLE",
            TargetType::Date => "DATE",
            TargetType::Timestamp => "TIMESTAMP",
            TargetType::Boolean => "BOOLEAN",
        }
    }
}

/// Qué hace "Manejar vacíos" con las celdas vacías de una columna.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum FillStrategy {
    /// Pone un valor fijo.
    Value,
    /// Pone el promedio de la columna.
    Mean,
    /// Pone la mediana de la columna.
    Median,
    /// Pone el valor que más se repite.
    MostCommon,
    /// Quita las filas donde la columna está vacía.
    DropRows,
}

/// Arreglos de "Limpiar texto". Se aplican en el orden de la lista.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum TextOp {
    Trim,
    CollapseSpaces,
    Lower,
    Upper,
    Title,
    RemoveAccents,
    EmptyToNull,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum JoinKind {
    /// Solo las filas que están en las dos tablas.
    Inner,
    /// Todas las filas de la tabla principal.
    Left,
    /// Todas las filas de las dos tablas.
    Full,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ExportFormat {
    Csv,
    Parquet,
    Json,
    Excel,
}

impl ExportFormat {
    pub fn extension(self) -> &'static str {
        match self {
            ExportFormat::Csv => "csv",
            ExportFormat::Parquet => "parquet",
            ExportFormat::Json => "json",
            ExportFormat::Excel => "xlsx",
        }
    }
}

/// Lo que hace un nodo. Los nombres coinciden con los del plan de la v1.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum NodeKind {
    ReadFile {
        path: String,
        format: FileFormat,
        /// Tabla del motor donde la app cargó el archivo. El SQL que ve el
        /// usuario sigue leyendo la ruta real, así se puede correr tal cual.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        source: Option<String>,
        /// Hoja de un Excel. Vacía es la primera.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        sheet: Option<String>,
    },
    ChangeType {
        column: String,
        to: TargetType,
        /// Formato para leer fechas escritas como texto, por ejemplo `%d/%m/%Y`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        format: Option<String>,
    },
    SelectColumns {
        columns: Vec<ColumnPick>,
    },
    Filter {
        column: String,
        op: FilterOp,
        #[serde(default)]
        value: Option<Value>,
    },
    RemoveDuplicates {
        #[serde(default)]
        columns: Vec<String>,
    },
    GroupBy {
        keys: Vec<String>,
        aggregates: Vec<Aggregate>,
    },
    Sort {
        keys: Vec<SortKey>,
    },
    FillNulls {
        column: String,
        strategy: FillStrategy,
        #[serde(default)]
        value: Option<Value>,
    },
    CleanText {
        column: String,
        ops: Vec<TextOp>,
    },
    /// Columna calculada con una fórmula.
    Formula {
        name: String,
        expr: String,
        /// La interfaz lo marca cuando `name` ya existe: así la reemplaza.
        #[serde(default)]
        replace: bool,
    },
    /// Une dos tablas por una columna. La entrada "left" es la principal.
    Join {
        kind: JoinKind,
        left_on: String,
        right_on: String,
    },
    /// Pone una tabla debajo de otra, juntando las columnas por nombre.
    Union {},
    /// Guarda el resultado en un archivo.
    Export {
        path: String,
        format: ExportFormat,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Node {
    pub id: String,
    #[serde(flatten)]
    pub kind: NodeKind,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Edge {
    pub from: String,
    pub to: String,
    /// Entrada del nodo destino: "left" o "right" en "Unir tablas".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Flow {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
}

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum FlowError {
    #[error("el nodo {0} no existe")]
    UnknownNode(String),
    #[error("el nodo {0} necesita una entrada")]
    MissingInput(String),
    #[error("el nodo {0} tiene más de una entrada")]
    TooManyInputs(String),
    #[error("el flujo tiene un ciclo")]
    Cycle,
    #[error("el nodo {0} está mal configurado: {1}")]
    Invalid(String, String),
}

/// Para quién se escribe el SQL.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mode {
    /// SQL legible que lee los archivos reales: el que ve y copia el usuario.
    Display,
    /// SQL que corre la app: lee las tablas donde ya cargó cada archivo.
    Execute,
}

impl Flow {
    /// SQL legible del nodo `target` (el de "Ver el SQL").
    pub fn compile(&self, target: &str) -> Result<String, FlowError> {
        self.compile_mode(target, Mode::Display)
    }

    /// SQL del nodo `target` en el modo pedido.
    pub fn compile_mode(&self, target: &str, mode: Mode) -> Result<String, FlowError> {
        let by_id: HashMap<&str, &Node> = self.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
        if !by_id.contains_key(target) {
            return Err(FlowError::UnknownNode(target.into()));
        }
        let mut inputs: HashMap<&str, Vec<&str>> = HashMap::new();
        let mut ports: HashMap<(&str, &str), &str> = HashMap::new();
        for e in &self.edges {
            if !by_id.contains_key(e.from.as_str()) {
                return Err(FlowError::UnknownNode(e.from.clone()));
            }
            if !by_id.contains_key(e.to.as_str()) {
                return Err(FlowError::UnknownNode(e.to.clone()));
            }
            inputs
                .entry(e.to.as_str())
                .or_default()
                .push(e.from.as_str());
            if let Some(p) = &e.port {
                ports.insert((e.to.as_str(), e.from.as_str()), p.as_str());
            }
        }

        // Orden: los ancestros de target, de la fuente al destino.
        let mut order: Vec<&str> = Vec::new();
        let mut done: HashSet<&str> = HashSet::new();
        let mut visiting: HashSet<&str> = HashSet::new();
        fn visit<'a>(
            id: &'a str,
            inputs: &HashMap<&'a str, Vec<&'a str>>,
            done: &mut HashSet<&'a str>,
            visiting: &mut HashSet<&'a str>,
            order: &mut Vec<&'a str>,
        ) -> Result<(), FlowError> {
            if done.contains(id) {
                return Ok(());
            }
            if !visiting.insert(id) {
                return Err(FlowError::Cycle);
            }
            if let Some(ins) = inputs.get(id) {
                for i in ins {
                    visit(i, inputs, done, visiting, order)?;
                }
            }
            visiting.remove(id);
            done.insert(id);
            order.push(id);
            Ok(())
        }
        visit(target, &inputs, &mut done, &mut visiting, &mut order)?;

        let mut ctes = Vec::new();
        for id in &order {
            let node = by_id[id];
            let mut ins = inputs.get(id).cloned().unwrap_or_default();
            // "left" va primero; las entradas sin puerto quedan en su orden.
            ins.sort_by_key(|i| match ports.get(&(*id, *i)).copied() {
                Some("left") => 0,
                Some("right") => 2,
                _ => 1,
            });
            let body = node_sql(node, &ins, mode)?;
            ctes.push(format!("{} AS (\n  {}\n)", cte_name(id), body));
        }
        Ok(format!(
            "WITH\n{}\nSELECT * FROM {}",
            ctes.join(",\n"),
            cte_name(target)
        ))
    }
}

impl Flow {
    /// SQL completo de un nodo "Guardar archivo": `COPY (consulta) TO 'ruta'`.
    /// Es lo que ve el usuario; la app guarda el archivo por su cuenta.
    pub fn export_sql(&self, target: &str) -> Result<String, FlowError> {
        let node = self
            .nodes
            .iter()
            .find(|n| n.id == target)
            .ok_or_else(|| FlowError::UnknownNode(target.into()))?;
        let NodeKind::Export { path, format } = &node.kind else {
            return self.compile(target);
        };
        let query = self.compile(target)?;
        let options = match format {
            ExportFormat::Csv => "FORMAT csv, HEADER",
            ExportFormat::Parquet => "FORMAT parquet",
            ExportFormat::Json => "FORMAT json, ARRAY true",
            ExportFormat::Excel => "FORMAT xlsx, HEADER true",
        };
        let note = if *format == ExportFormat::Excel {
            "-- Excel en DuckDB necesita antes: INSTALL excel; LOAD excel;\n"
        } else {
            ""
        };
        let indented = query.replace('\n', "\n  ");
        Ok(format!(
            "{note}COPY (\n  {indented}\n) TO {} ({options})",
            string(path)
        ))
    }
}

/// Nombre de la CTE de un nodo: legible y siempre válido.
pub fn cte_name(id: &str) -> String {
    let clean: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    ident(&format!("n_{clean}"))
}

fn single_input<'a>(node: &Node, ins: &[&'a str]) -> Result<&'a str, FlowError> {
    match ins {
        [] => Err(FlowError::MissingInput(node.id.clone())),
        [one] => Ok(one),
        _ => Err(FlowError::TooManyInputs(node.id.clone())),
    }
}

fn node_sql(node: &Node, ins: &[&str], mode: Mode) -> Result<String, FlowError> {
    let invalid = |msg: &str| FlowError::Invalid(node.id.clone(), msg.into());
    Ok(match &node.kind {
        NodeKind::ReadFile {
            path,
            format,
            source,
            sheet,
        } => {
            if !ins.is_empty() {
                return Err(FlowError::TooManyInputs(node.id.clone()));
            }
            if let (Mode::Execute, Some(table)) = (mode, source) {
                return Ok(format!("SELECT * FROM {}", ident(table)));
            }
            if path.trim().is_empty() {
                return Err(invalid("falta el archivo"));
            }
            let f = match format {
                FileFormat::Csv => "read_csv",
                FileFormat::Parquet => "read_parquet",
                FileFormat::Json => "read_json",
                FileFormat::Excel => {
                    let sheet = match sheet {
                        Some(s) if !s.trim().is_empty() => format!(", sheet = {}", string(s)),
                        _ => String::new(),
                    };
                    return Ok(format!(
                        "SELECT * FROM read_xlsx({}{sheet}, header = true)",
                        string(path)
                    ));
                }
            };
            format!("SELECT * FROM {f}({})", string(path))
        }
        NodeKind::ChangeType { column, to, format } => {
            let src = cte_name(single_input(node, ins)?);
            if column.trim().is_empty() {
                return Err(invalid("elige una columna"));
            }
            let col = ident(column);
            let expr = match (to, format) {
                (TargetType::Date, Some(f)) if !f.trim().is_empty() => {
                    format!(
                        "CAST(try_strptime(CAST({col} AS VARCHAR), {}) AS DATE)",
                        string(f)
                    )
                }
                (TargetType::Timestamp, Some(f)) if !f.trim().is_empty() => {
                    format!("try_strptime(CAST({col} AS VARCHAR), {})", string(f))
                }
                (TargetType::Decimal, _) | (TargetType::Integer, _) => {
                    // Acepta "1.234,5" y "1,234.5" quitando espacios.
                    format!("TRY_CAST(trim(CAST({col} AS VARCHAR)) AS {})", to.sql())
                }
                _ => format!("TRY_CAST({col} AS {})", to.sql()),
            };
            format!("SELECT * REPLACE ({expr} AS {col}) FROM {src}")
        }
        NodeKind::SelectColumns { columns } => {
            let src = cte_name(single_input(node, ins)?);
            if columns.is_empty() {
                return Err(invalid("elige al menos una columna"));
            }
            let cols: Vec<String> = columns
                .iter()
                .map(|c| match &c.rename {
                    Some(r) if !r.trim().is_empty() && r != &c.name => {
                        format!("{} AS {}", ident(&c.name), ident(r))
                    }
                    _ => ident(&c.name),
                })
                .collect();
            format!("SELECT {} FROM {src}", cols.join(", "))
        }
        NodeKind::Filter { column, op, value } => {
            let src = cte_name(single_input(node, ins)?);
            let col = ident(column);
            let need = || value.as_ref().ok_or_else(|| invalid("falta el valor"));
            let cond = match op {
                FilterOp::IsNull => format!("{col} IS NULL"),
                FilterOp::NotNull => format!("{col} IS NOT NULL"),
                FilterOp::Contains => match need()? {
                    Value::Text(t) => format!("contains(CAST({col} AS VARCHAR), {})", string(t)),
                    other => format!(
                        "contains(CAST({col} AS VARCHAR), {})",
                        string(&literal(other))
                    ),
                },
                op => {
                    let sym = match op {
                        FilterOp::Eq => "=",
                        FilterOp::Ne => "<>",
                        FilterOp::Gt => ">",
                        FilterOp::Ge => ">=",
                        FilterOp::Lt => "<",
                        FilterOp::Le => "<=",
                        _ => unreachable!(),
                    };
                    format!("{col} {sym} {}", literal(need()?))
                }
            };
            format!("SELECT * FROM {src} WHERE {cond}")
        }
        NodeKind::RemoveDuplicates { columns } => {
            let src = cte_name(single_input(node, ins)?);
            if columns.is_empty() {
                format!("SELECT DISTINCT * FROM {src}")
            } else {
                let keys: Vec<String> = columns.iter().map(|c| ident(c)).collect();
                format!("SELECT DISTINCT ON ({}) * FROM {src}", keys.join(", "))
            }
        }
        NodeKind::GroupBy { keys, aggregates } => {
            let src = cte_name(single_input(node, ins)?);
            if aggregates.is_empty() {
                return Err(invalid("agrega al menos un resumen"));
            }
            let mut sel: Vec<String> = keys.iter().map(|k| ident(k)).collect();
            for a in aggregates {
                let f = match a.func {
                    AggFn::Count => "count",
                    AggFn::Sum => "sum",
                    AggFn::Avg => "avg",
                    AggFn::Min => "min",
                    AggFn::Max => "max",
                };
                let arg = match (&a.func, &a.column) {
                    (AggFn::Count, None) => "*".to_string(),
                    (_, Some(c)) => ident(c),
                    (_, None) => return Err(invalid("el resumen necesita una columna")),
                };
                sel.push(format!("{f}({arg}) AS {}", ident(&a.alias)));
            }
            if keys.is_empty() {
                format!("SELECT {} FROM {src}", sel.join(", "))
            } else {
                let g: Vec<String> = keys.iter().map(|k| ident(k)).collect();
                format!(
                    "SELECT {} FROM {src} GROUP BY {}",
                    sel.join(", "),
                    g.join(", ")
                )
            }
        }
        NodeKind::Sort { keys } => {
            let src = cte_name(single_input(node, ins)?);
            if keys.is_empty() {
                return Err(invalid("elige una columna para ordenar"));
            }
            let k: Vec<String> = keys
                .iter()
                .map(|k| {
                    format!(
                        "{}{}",
                        ident(&k.column),
                        if k.descending { " DESC" } else { "" }
                    )
                })
                .collect();
            format!("SELECT * FROM {src} ORDER BY {}", k.join(", "))
        }
        NodeKind::FillNulls {
            column,
            strategy,
            value,
        } => {
            let src = cte_name(single_input(node, ins)?);
            if column.trim().is_empty() {
                return Err(invalid("elige una columna"));
            }
            let col = ident(column);
            let fill = match strategy {
                FillStrategy::DropRows => {
                    return Ok(format!("SELECT * FROM {src} WHERE {col} IS NOT NULL"))
                }
                FillStrategy::Value => {
                    literal(value.as_ref().ok_or_else(|| invalid("falta el valor"))?)
                }
                FillStrategy::Mean => format!("avg({col}) OVER ()"),
                FillStrategy::Median => format!("median({col}) OVER ()"),
                FillStrategy::MostCommon => format!("mode({col}) OVER ()"),
            };
            format!("SELECT * REPLACE (coalesce({col}, {fill}) AS {col}) FROM {src}")
        }
        NodeKind::CleanText { column, ops } => {
            let src = cte_name(single_input(node, ins)?);
            if column.trim().is_empty() {
                return Err(invalid("elige una columna"));
            }
            if ops.is_empty() {
                return Err(invalid("elige al menos un arreglo"));
            }
            let col = ident(column);
            let mut e = format!("CAST({col} AS VARCHAR)");
            for op in ops {
                e = match op {
                    TextOp::Trim => format!("trim({e})"),
                    TextOp::CollapseSpaces => format!("regexp_replace({e}, '\\s+', ' ', 'g')"),
                    TextOp::Lower => format!("lower({e})"),
                    TextOp::Upper => format!("upper({e})"),
                    TextOp::Title => format!(
                        "list_reduce(list_transform(string_split(lower({e}), ' '), lambda w: upper(w[1]) || w[2:]), lambda a, b: a || ' ' || b)"
                    ),
                    TextOp::RemoveAccents => format!("strip_accents({e})"),
                    TextOp::EmptyToNull => format!("nullif({e}, '')"),
                };
            }
            format!("SELECT * REPLACE ({e} AS {col}) FROM {src}")
        }
        NodeKind::Formula {
            name,
            expr,
            replace,
        } => {
            let src = cte_name(single_input(node, ins)?);
            if name.trim().is_empty() {
                return Err(invalid("ponle nombre a la columna"));
            }
            let e = crate::formula::to_sql(expr, None)
                .map_err(|e| invalid(&format!("la fórmula tiene un error ({})", e.code)))?;
            // La fórmula original queda como comentario para quien lea el SQL.
            let note = format!("/* {} */ ", expr.replace("*/", "* /").replace('\n', " "));
            let col = ident(name);
            if *replace {
                format!("SELECT * REPLACE ({note}{e} AS {col}) FROM {src}")
            } else {
                format!("SELECT *, {note}{e} AS {col} FROM {src}")
            }
        }
        NodeKind::Join {
            kind,
            left_on,
            right_on,
        } => {
            let (l, r) = match ins {
                [l, r] => (cte_name(l), cte_name(r)),
                [] | [_] => return Err(FlowError::MissingInput(node.id.clone())),
                _ => return Err(FlowError::TooManyInputs(node.id.clone())),
            };
            if left_on.trim().is_empty() || right_on.trim().is_empty() {
                return Err(invalid("elige la columna de cada tabla"));
            }
            let j = match kind {
                JoinKind::Inner => "JOIN",
                JoinKind::Left => "LEFT JOIN",
                JoinKind::Full => "FULL JOIN",
            };
            // Si las columnas se llaman igual, la de la derecha no se repite.
            let right_cols = if left_on == right_on && *kind != JoinKind::Full {
                format!("b.* EXCLUDE ({})", ident(right_on))
            } else {
                "b.*".into()
            };
            format!(
                "SELECT a.*, {right_cols} FROM {l} AS a {j} {r} AS b ON a.{} = b.{}",
                ident(left_on),
                ident(right_on)
            )
        }
        NodeKind::Union {} => {
            if ins.len() < 2 {
                return Err(FlowError::MissingInput(node.id.clone()));
            }
            let parts: Vec<String> = ins
                .iter()
                .map(|i| format!("SELECT * FROM {}", cte_name(i)))
                .collect();
            parts.join(" UNION ALL BY NAME ")
        }
        // La ruta se revisa al guardar; la vista previa muestra lo que se va a guardar.
        NodeKind::Export { .. } => format!("SELECT * FROM {}", cte_name(single_input(node, ins)?)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn demo(path: &str) -> Flow {
        serde_json::from_value(serde_json::json!({
            "nodes": [
                {"id": "leer", "type": "read_file", "path": path, "format": "csv"},
                {"id": "dup", "type": "remove_duplicates", "columns": ["id_pedido"]},
                {"id": "filtro", "type": "filter", "column": "anio", "op": "eq", "value": 2026},
                {"id": "cols", "type": "select_columns", "columns": [{"name": "ciudad"}, {"name": "total", "rename": "total_cop"}]},
                {"id": "agrupar", "type": "group_by", "keys": ["ciudad"], "aggregates": [
                    {"func": "count", "alias": "pedidos"},
                    {"func": "sum", "column": "total_cop", "alias": "total_cop"}
                ]},
                {"id": "orden", "type": "sort", "keys": [{"column": "total_cop", "descending": true}]}
            ],
            "edges": [
                {"from": "leer", "to": "dup"}, {"from": "dup", "to": "filtro"},
                {"from": "filtro", "to": "cols"}, {"from": "cols", "to": "agrupar"},
                {"from": "agrupar", "to": "orden"}
            ]
        }))
        .unwrap()
    }

    #[test]
    fn compila_flujo_de_seis_nodos() {
        let sql = demo("ventas.csv").compile("orden").unwrap();
        assert!(sql.starts_with("WITH\n\"n_leer\" AS"));
        assert!(sql.contains("read_csv('ventas.csv')"));
        assert!(sql.contains("DISTINCT ON (\"id_pedido\")"));
        assert!(sql.contains("\"anio\" = 2026"));
        assert!(sql.contains("\"total\" AS \"total_cop\""));
        assert!(sql.contains("ORDER BY \"total_cop\" DESC"));
        assert!(sql.ends_with("SELECT * FROM \"n_orden\""));
    }

    #[test]
    fn compila_solo_los_ancestros() {
        let sql = demo("ventas.csv").compile("filtro").unwrap();
        assert!(!sql.contains("n_agrupar"));
        assert!(sql.ends_with("SELECT * FROM \"n_filtro\""));
    }

    #[test]
    fn detecta_ciclos_y_entradas_faltantes() {
        let mut f = demo("ventas.csv");
        f.edges.push(Edge {
            from: "orden".into(),
            to: "leer".into(),
            port: None,
        });
        assert!(matches!(
            f.compile("orden"),
            Err(FlowError::Cycle) | Err(FlowError::TooManyInputs(_))
        ));
        let mut g = demo("ventas.csv");
        g.edges.retain(|e| e.to != "filtro");
        assert_eq!(
            g.compile("filtro"),
            Err(FlowError::MissingInput("filtro".into()))
        );
    }

    #[test]
    fn modo_ejecucion_lee_la_tabla_cargada() {
        let mut f = demo("ventas.csv");
        if let NodeKind::ReadFile { source, .. } = &mut f.nodes[0].kind {
            *source = Some("src_1".into());
        }
        assert!(f
            .compile("leer")
            .unwrap()
            .contains("read_csv('ventas.csv')"));
        let exec = f.compile_mode("leer", Mode::Execute).unwrap();
        assert!(exec.contains("SELECT * FROM \"src_1\""));
        assert!(!exec.contains("read_csv"));
    }

    #[test]
    fn cambiar_tipo_usa_try_cast() {
        let mut f = demo("ventas.csv");
        f.nodes.push(Node {
            id: "tipo".into(),
            kind: NodeKind::ChangeType {
                column: "total".into(),
                to: TargetType::Decimal,
                format: None,
            },
        });
        f.edges.push(Edge {
            from: "leer".into(),
            to: "tipo".into(),
            port: None,
        });
        let sql = f.compile("tipo").unwrap();
        assert!(sql.contains(
            "SELECT * REPLACE (TRY_CAST(trim(CAST(\"total\" AS VARCHAR)) AS DOUBLE) AS \"total\")"
        ));
    }

    #[test]
    fn ruta_maliciosa_queda_como_texto() {
        let sql = demo("x'); DROP TABLE t; --").compile("leer").unwrap();
        assert!(sql.contains("read_csv('x''); DROP TABLE t; --')"));
    }
}

#[cfg(test)]
mod engine_tests {
    use super::{Flow, Mode};
    use crate::{demo, Engine, EngineConfig};

    #[test]
    fn flujo_demo_corre_en_duckdb() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir
            .path()
            .join("ventas.csv")
            .to_string_lossy()
            .replace('\\', "/");
        let e = Engine::open(EngineConfig::default()).unwrap();
        e.execute(&demo::generator_sql(20_000, &path)).unwrap();
        let flow = demo::flow(&path);
        let total = e.count(&flow.compile("leer").unwrap()).unwrap();
        let sin_dup = e.count(&flow.compile("dup").unwrap()).unwrap();
        assert_eq!(total, 20_000);
        assert!(
            sin_dup < total,
            "los datos de prueba traen duplicados a propósito"
        );
        let p = e.page(&flow.compile("orden").unwrap(), 0, 100).unwrap();
        assert_eq!(p.rows.len(), 10, "diez ciudades");
        assert_eq!(
            p.columns
                .iter()
                .map(|c| c.name.as_str())
                .collect::<Vec<_>>(),
            ["ciudad", "pedidos", "total_cop"]
        );
    }

    /// Corre un flujo de prueba en un motor en memoria y devuelve sus filas.
    fn run(flow: &Flow, target: &str) -> Vec<Vec<serde_json::Value>> {
        let e = crate::Engine::open(crate::EngineConfig::default()).unwrap();
        e.execute(
            "CREATE TABLE clientes AS SELECT * FROM (VALUES
                (1, '  ana   pérez ', 'Tunja', 100),
                (2, 'LUIS GÓMEZ', NULL, NULL),
                (3, '', 'Bogotá', 300)
             ) v(id, nombre, ciudad, monto);
             CREATE TABLE ciudades AS SELECT * FROM (VALUES
                ('Tunja', 'Boyacá'), ('Bogotá', 'Cundinamarca')
             ) v(ciudad, depto);",
        )
        .unwrap();
        let sql = flow.compile_mode(target, Mode::Execute).unwrap();
        e.page(&sql, 0, 100).unwrap().rows
    }

    fn flow_of(nodes: serde_json::Value, edges: serde_json::Value) -> Flow {
        let mut all = vec![
            serde_json::json!({"id": "c", "type": "read_file", "path": "clientes.csv", "format": "csv", "source": "clientes"}),
            serde_json::json!({"id": "d", "type": "read_file", "path": "ciudades.xlsx", "format": "excel", "source": "ciudades", "sheet": "Hoja1"}),
        ];
        all.extend(nodes.as_array().unwrap().iter().cloned());
        serde_json::from_value(serde_json::json!({"nodes": all, "edges": edges})).unwrap()
    }

    #[test]
    fn manejar_vacios() {
        let f = flow_of(
            serde_json::json!([
                {"id": "v", "type": "fill_nulls", "column": "monto", "strategy": "mean"},
                {"id": "x", "type": "fill_nulls", "column": "ciudad", "strategy": "value", "value": "Sin ciudad"},
                {"id": "q", "type": "fill_nulls", "column": "ciudad", "strategy": "drop_rows"}
            ]),
            serde_json::json!([{"from": "c", "to": "v"}, {"from": "v", "to": "x"}, {"from": "c", "to": "q"}]),
        );
        let rows = run(&f, "x");
        assert_eq!(rows[1][2], serde_json::json!("Sin ciudad"));
        assert_eq!(rows[1][3], serde_json::json!(200.0));
        assert_eq!(run(&f, "q").len(), 2);
    }

    #[test]
    fn limpiar_texto() {
        let f = flow_of(
            serde_json::json!([
                {"id": "t", "type": "clean_text", "column": "nombre",
                 "ops": ["trim", "collapse_spaces", "title", "remove_accents", "empty_to_null"]}
            ]),
            serde_json::json!([{"from": "c", "to": "t"}]),
        );
        let rows = run(&f, "t");
        assert_eq!(rows[0][1], serde_json::json!("Ana Perez"));
        assert_eq!(rows[1][1], serde_json::json!("Luis Gomez"));
        assert_eq!(rows[2][1], serde_json::Value::Null);
    }

    #[test]
    fn formula_nueva_y_reemplazo() {
        let f = flow_of(
            serde_json::json!([
                {"id": "f", "type": "formula", "name": "con_iva", "expr": "REDONDEAR(SI_VACIO([monto], 0) * 1.19, 1)"},
                {"id": "g", "type": "formula", "name": "monto", "expr": "[monto] * 2", "replace": true}
            ]),
            serde_json::json!([{"from": "c", "to": "f"}, {"from": "f", "to": "g"}]),
        );
        let sql = f.compile("f").unwrap();
        assert!(sql.contains("/* REDONDEAR(SI_VACIO([monto], 0) * 1.19, 1) */"));
        let rows = run(&f, "g");
        assert_eq!(rows[0][3], serde_json::json!(200));
        assert_eq!(rows[0][4], serde_json::json!(119.0));
    }

    #[test]
    fn unir_y_apilar() {
        let f = flow_of(
            serde_json::json!([
                {"id": "j", "type": "join", "kind": "left", "left_on": "ciudad", "right_on": "ciudad"},
                {"id": "u", "type": "union"}
            ]),
            serde_json::json!([
                {"from": "d", "to": "j", "port": "right"}, {"from": "c", "to": "j", "port": "left"},
                {"from": "c", "to": "u"}, {"from": "d", "to": "u"}
            ]),
        );
        let sql = f.compile("j").unwrap();
        assert!(sql.contains("FROM \"n_c\" AS a LEFT JOIN \"n_d\" AS b"));
        assert!(sql.contains("read_xlsx('ciudades.xlsx', sheet = 'Hoja1', header = true)"));
        let rows = run(&f, "j");
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].len(), 5, "la columna ciudad no se repite");
        let rows = run(&f, "u");
        assert_eq!(rows.len(), 5);
    }

    #[test]
    fn guardar_archivo_muestra_copy() {
        let f = flow_of(
            serde_json::json!([{"id": "s", "type": "export", "path": "C:/datos/salida.csv", "format": "csv"}]),
            serde_json::json!([{"from": "c", "to": "s"}]),
        );
        let sql = f.export_sql("s").unwrap();
        assert!(sql.starts_with("COPY (\n  WITH"));
        assert!(sql.ends_with(") TO 'C:/datos/salida.csv' (FORMAT csv, HEADER)"));
    }
}
