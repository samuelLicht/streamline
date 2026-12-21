//! Gráficos del tablero.
//!
//! Cada gráfico lee el resultado de un nodo del flujo y le pide a DuckDB los
//! datos ya agrupados o muestreados, así la interfaz nunca recibe millones de
//! filas. Los filtros del tablero se agregan como `WHERE` a todos los gráficos
//! cuyo nodo tenga la columna filtrada: eso es el filtro cruzado.

use crate::flow::AggFn;
use crate::sql::{ident, literal, Value};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ChartKind {
    /// Barras: un valor por categoría.
    Bar,
    /// Líneas: un valor a lo largo de una fecha o un número.
    Line,
    /// Dispersión: dos números por fila, con una muestra si hay muchas.
    Scatter,
    /// Histograma: cuántas filas caen en cada rango de un número.
    Histogram,
    /// Cifra clave: un solo número grande.
    Kpi,
    /// Tabla resumen: filas y un valor por categoría.
    Table,
}

/// Cómo se agrupan las fechas en un gráfico de líneas.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Grain {
    Day,
    Week,
    Month,
    Year,
}

impl Grain {
    fn sql(self) -> &'static str {
        match self {
            Grain::Day => "day",
            Grain::Week => "week",
            Grain::Month => "month",
            Grain::Year => "year",
        }
    }
}

fn default_agg() -> AggFn {
    AggFn::Count
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ChartSpec {
    pub id: String,
    pub kind: ChartKind,
    /// Nodo del flujo del que salen los datos.
    pub node: String,
    #[serde(default)]
    pub title: String,
    /// Categoría (barras, tabla), eje X (líneas, dispersión).
    #[serde(default)]
    pub x: Option<String>,
    /// Número a resumir (barras, líneas, cifra, tabla), eje Y (dispersión)
    /// o columna del histograma.
    #[serde(default)]
    pub y: Option<String>,
    #[serde(default = "default_agg")]
    pub agg: AggFn,
    #[serde(default)]
    pub grain: Option<Grain>,
    #[serde(default)]
    pub bins: Option<u32>,
    #[serde(default)]
    pub limit: Option<u32>,
}

/// Un filtro del tablero: la columna debe tener uno de estos valores.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DashFilter {
    pub column: String,
    pub values: Vec<Value>,
    /// Si el filtro salió de un gráfico de líneas por mes o año, compara
    /// la fecha agrupada igual.
    #[serde(default)]
    pub grain: Option<Grain>,
    /// Gráfico que creó el filtro. Ese gráfico no se filtra a sí mismo, así
    /// se sigue viendo qué barra está elegida.
    #[serde(default)]
    pub from_chart: Option<String>,
}

fn agg_expr(agg: &AggFn, y: Option<&str>) -> Result<String, String> {
    let f = match agg {
        AggFn::Count => return Ok("count(*)".into()),
        AggFn::Sum => "sum",
        AggFn::Avg => "avg",
        AggFn::Min => "min",
        AggFn::Max => "max",
    };
    let y = y.ok_or("elige la columna a resumir")?;
    Ok(format!("{f}({})", ident(y)))
}

fn where_clause(spec: &ChartSpec, filters: &[DashFilter], columns: &[String]) -> String {
    let mut conds = Vec::new();
    for f in filters {
        if f.from_chart.as_deref() == Some(spec.id.as_str()) {
            continue;
        }
        if !columns.iter().any(|c| c == &f.column) || f.values.is_empty() {
            continue;
        }
        let col = ident(&f.column);
        let target = match f.grain {
            Some(g) => format!("date_trunc('{}', {col})", g.sql()),
            None => col.clone(),
        };
        let (nulls, vals): (Vec<&Value>, Vec<&Value>) =
            f.values.iter().partition(|v| matches!(v, Value::Null));
        let mut parts = Vec::new();
        if !vals.is_empty() {
            let list: Vec<String> = vals.iter().map(|v| literal(v)).collect();
            parts.push(format!("{target} IN ({})", list.join(", ")));
        }
        if !nulls.is_empty() {
            parts.push(format!("{col} IS NULL"));
        }
        conds.push(format!("({})", parts.join(" OR ")));
    }
    if conds.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", conds.join(" AND "))
    }
}

/// SQL de un gráfico sobre `node_sql` (la consulta del nodo). `columns` son
/// las columnas de ese nodo, para saber qué filtros le tocan.
///
/// Columnas del resultado según el tipo:
/// barras, líneas y tabla: `etiqueta`, `valor` (y `filas` en la tabla);
/// dispersión: `x`, `y`; histograma: `desde`, `hasta`, `filas`; cifra: `valor`.
pub fn chart_sql(
    node_sql: &str,
    spec: &ChartSpec,
    filters: &[DashFilter],
    columns: &[String],
) -> Result<String, String> {
    let src = format!("({node_sql}) AS datos");
    let w = where_clause(spec, filters, columns);
    let need = |c: &Option<String>, what: &str| -> Result<String, String> {
        match c {
            Some(c) if !c.trim().is_empty() => {
                if columns.iter().any(|x| x == c) {
                    Ok(c.clone())
                } else {
                    Err(format!("la columna {c} ya no existe en ese nodo"))
                }
            }
            _ => Err(format!("elige {what}")),
        }
    };
    let y_opt = match &spec.y {
        Some(y) if !y.trim().is_empty() => Some(need(&spec.y, "")?),
        _ => None,
    };
    let limit = spec.limit.unwrap_or(20).clamp(1, 500);
    Ok(match spec.kind {
        ChartKind::Bar => {
            let x = ident(&need(&spec.x, "la categoría")?);
            let v = agg_expr(&spec.agg, y_opt.as_deref())?;
            format!(
                "SELECT {x} AS etiqueta, {v} AS valor FROM {src}{w} GROUP BY 1 ORDER BY valor DESC NULLS LAST LIMIT {limit}"
            )
        }
        ChartKind::Line => {
            let x = ident(&need(&spec.x, "el eje horizontal")?);
            let xe = match spec.grain {
                Some(g) => format!("date_trunc('{}', {x})", g.sql()),
                None => x,
            };
            let v = agg_expr(&spec.agg, y_opt.as_deref())?;
            format!(
                "SELECT {xe} AS etiqueta, {v} AS valor FROM {src}{w} GROUP BY 1 ORDER BY 1 NULLS LAST LIMIT 2000"
            )
        }
        ChartKind::Scatter => {
            let x = ident(&need(&spec.x, "el eje horizontal")?);
            let y = ident(&need(&spec.y, "el eje vertical")?);
            let more = if w.is_empty() { " WHERE" } else { " AND" };
            format!(
                "SELECT * FROM (SELECT {x} AS x, {y} AS y FROM {src}{w}{more} {x} IS NOT NULL AND {y} IS NOT NULL) USING SAMPLE reservoir(2000 ROWS) REPEATABLE (42)"
            )
        }
        ChartKind::Histogram => {
            let y = ident(&need(&spec.y, "la columna")?);
            let n = spec.bins.unwrap_or(20).clamp(2, 100);
            let more = if w.is_empty() { " WHERE" } else { " AND" };
            format!(
                "WITH d AS (SELECT CAST({y} AS DOUBLE) AS v FROM {src}{w}{more} {y} IS NOT NULL), \
                 s AS (SELECT min(v) AS lo, max(v) AS hi FROM d), \
                 b AS (SELECT CAST(coalesce(least(floor((v - lo) / nullif((hi - lo) / {n}, 0)), {n} - 1), 0) AS BIGINT) AS i FROM d, s) \
                 SELECT lo + i * (hi - lo) / {n} AS desde, lo + (i + 1) * (hi - lo) / {n} AS hasta, count(*) AS filas \
                 FROM b, s GROUP BY i, lo, hi ORDER BY i"
            )
        }
        ChartKind::Kpi => {
            let v = agg_expr(&spec.agg, y_opt.as_deref())?;
            format!("SELECT {v} AS valor FROM {src}{w}")
        }
        ChartKind::Table => {
            let v = agg_expr(&spec.agg, y_opt.as_deref())?;
            match &spec.x {
                Some(x) if !x.trim().is_empty() => {
                    let x = ident(&need(&spec.x, "")?);
                    format!(
                        "SELECT {x} AS etiqueta, count(*) AS filas, {v} AS valor FROM {src}{w} GROUP BY 1 ORDER BY valor DESC NULLS LAST LIMIT {limit}"
                    )
                }
                _ => format!("SELECT count(*) AS filas, {v} AS valor FROM {src}{w}"),
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Engine, EngineConfig};

    fn engine() -> Engine {
        let e = Engine::open(EngineConfig::default()).unwrap();
        e.execute(
            "CREATE TABLE v AS SELECT * FROM (VALUES
                ('Tunja', DATE '2026-01-03', 100, 1),
                ('Tunja', DATE '2026-01-20', 300, 2),
                ('Cali', DATE '2026-02-02', 50, 3),
                ('Bogotá', DATE '2026-02-15', 200, 4),
                (NULL, DATE '2026-03-01', 10, 5)
             ) t(ciudad, fecha, monto, id)",
        )
        .unwrap();
        e
    }

    fn cols() -> Vec<String> {
        ["ciudad", "fecha", "monto", "id"]
            .map(String::from)
            .to_vec()
    }

    fn spec(kind: ChartKind, x: Option<&str>, y: Option<&str>, agg: AggFn) -> ChartSpec {
        ChartSpec {
            id: "g1".into(),
            kind,
            node: "n".into(),
            title: String::new(),
            x: x.map(String::from),
            y: y.map(String::from),
            agg,
            grain: None,
            bins: None,
            limit: None,
        }
    }

    fn rows(e: &Engine, sql: &str) -> Vec<Vec<serde_json::Value>> {
        e.page(sql, 0, 100).unwrap().rows
    }

    #[test]
    fn barras_ordenadas_por_valor() {
        let e = engine();
        let s = spec(ChartKind::Bar, Some("ciudad"), Some("monto"), AggFn::Sum);
        let r = rows(&e, &chart_sql("SELECT * FROM v", &s, &[], &cols()).unwrap());
        assert_eq!(r[0][0], serde_json::json!("Tunja"));
        assert_eq!(r[0][1], serde_json::json!(400.0));
        assert_eq!(r.len(), 4);
    }

    #[test]
    fn lineas_por_mes() {
        let e = engine();
        let mut s = spec(ChartKind::Line, Some("fecha"), None, AggFn::Count);
        s.grain = Some(Grain::Month);
        let r = rows(&e, &chart_sql("SELECT * FROM v", &s, &[], &cols()).unwrap());
        assert_eq!(r.len(), 3);
        assert_eq!(r[0][1], serde_json::json!(2));
    }

    #[test]
    fn filtro_cruzado_y_el_grafico_que_lo_crea() {
        let e = engine();
        let f = DashFilter {
            column: "ciudad".into(),
            values: vec![Value::Text("Tunja".into())],
            grain: None,
            from_chart: Some("g1".into()),
        };
        let kpi = ChartSpec {
            id: "g2".into(),
            ..spec(ChartKind::Kpi, None, Some("monto"), AggFn::Sum)
        };
        let r = rows(
            &e,
            &chart_sql("SELECT * FROM v", &kpi, &[f.clone()], &cols()).unwrap(),
        );
        assert_eq!(r[0][0], serde_json::json!(400.0));
        // El gráfico que creó el filtro sigue mostrando todas las barras.
        let bars = spec(ChartKind::Bar, Some("ciudad"), None, AggFn::Count);
        let r = rows(
            &e,
            &chart_sql("SELECT * FROM v", &bars, &[f.clone()], &cols()).unwrap(),
        );
        assert_eq!(r.len(), 4);
        // Un nodo sin esa columna no se filtra.
        let otros = vec!["monto".to_string()];
        let sql = chart_sql("SELECT monto FROM v", &kpi, &[f], &otros).unwrap();
        assert!(!sql.contains("WHERE"));
    }

    #[test]
    fn filtro_por_mes_y_por_vacio() {
        let e = engine();
        let f = DashFilter {
            column: "fecha".into(),
            values: vec![Value::Text("2026-01-01".into())],
            grain: Some(Grain::Month),
            from_chart: None,
        };
        let kpi = spec(ChartKind::Kpi, None, None, AggFn::Count);
        let r = rows(
            &e,
            &chart_sql("SELECT * FROM v", &kpi, &[f], &cols()).unwrap(),
        );
        assert_eq!(r[0][0], serde_json::json!(2));
        let f = DashFilter {
            column: "ciudad".into(),
            values: vec![Value::Null],
            grain: None,
            from_chart: None,
        };
        let r = rows(
            &e,
            &chart_sql("SELECT * FROM v", &kpi, &[f], &cols()).unwrap(),
        );
        assert_eq!(r[0][0], serde_json::json!(1));
    }

    #[test]
    fn histograma_dispersion_y_tabla() {
        let e = engine();
        let mut h = spec(ChartKind::Histogram, None, Some("monto"), AggFn::Count);
        h.bins = Some(3);
        let r = rows(&e, &chart_sql("SELECT * FROM v", &h, &[], &cols()).unwrap());
        let total: i64 = r.iter().map(|x| x[2].as_i64().unwrap()).sum();
        assert_eq!(total, 5);
        assert_eq!(r[0][0], serde_json::json!(10.0));
        let s = spec(ChartKind::Scatter, Some("id"), Some("monto"), AggFn::Count);
        assert_eq!(
            rows(&e, &chart_sql("SELECT * FROM v", &s, &[], &cols()).unwrap()).len(),
            5
        );
        let t = spec(ChartKind::Table, Some("ciudad"), Some("monto"), AggFn::Avg);
        let r = rows(&e, &chart_sql("SELECT * FROM v", &t, &[], &cols()).unwrap());
        assert_eq!(r[0].len(), 3);
        // Un histograma con un solo valor no divide por cero.
        let one = chart_sql(
            "SELECT 5 AS monto FROM range(3)",
            &h,
            &[],
            &["monto".into()],
        )
        .unwrap();
        assert_eq!(rows(&e, &one)[0][2], serde_json::json!(3));
    }

    #[test]
    fn valores_y_columnas_escapados() {
        let f = DashFilter {
            column: "ciudad".into(),
            values: vec![Value::Text("x'); DROP TABLE v; --".into())],
            grain: None,
            from_chart: None,
        };
        let s = spec(ChartKind::Kpi, None, None, AggFn::Count);
        let sql = chart_sql("SELECT * FROM v", &s, &[f], &cols()).unwrap();
        assert!(sql.contains("IN ('x''); DROP TABLE v; --')"));
        let bad = spec(ChartKind::Bar, Some("no_existe"), None, AggFn::Count);
        assert!(chart_sql("SELECT * FROM v", &bad, &[], &cols()).is_err());
    }
}
