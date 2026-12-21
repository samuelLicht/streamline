//! Semáforo de calidad: revisa cada columna al importar.
//!
//! Usa `SUMMARIZE` de DuckDB (vacíos, valores distintos, mínimo y máximo en una
//! pasada) y algunas revisiones extra en las columnas de texto: números o
//! fechas escritos como texto y espacios de sobra. En tablas grandes las
//! revisiones de texto se hacen sobre una muestra.

use crate::engine::{Engine, EngineError};
use crate::flow::{NodeKind, TargetType, TextOp};
use crate::sql::ident;
use serde::Serialize;

const SAMPLE_ROWS: u64 = 200_000;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, PartialOrd)]
#[serde(rename_all = "snake_case")]
pub enum Level {
    Ok,
    Warn,
    Bad,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum IssueKind {
    Nulls,
    Duplicates,
    NumbersAsText,
    DatesAsText,
    ExtraSpaces,
    SingleValue,
}

#[derive(Debug, Clone, Serialize)]
pub struct Issue {
    pub kind: IssueKind,
    pub level: Level,
    /// Filas afectadas (en la muestra si `sampled`).
    pub count: u64,
    pub sampled: bool,
    /// Nodo que lo arregla, si ya existe en la app.
    pub fix: Option<NodeKind>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ColumnProfile {
    pub name: String,
    pub data_type: String,
    pub nulls: u64,
    pub distinct_approx: u64,
    pub min: Option<String>,
    pub max: Option<String>,
    pub level: Level,
    pub issues: Vec<Issue>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Profile {
    pub rows: u64,
    pub duplicate_rows: u64,
    pub columns: Vec<ColumnProfile>,
    pub millis: f64,
}

/// Perfil de calidad de la tabla `table`.
pub fn profile(engine: &Engine, table: &str) -> Result<Profile, EngineError> {
    let t = std::time::Instant::now();
    let tbl = ident(table);
    let conn = engine.connection();
    let rows: i64 = conn.query_row(&format!("SELECT count(*) FROM {tbl}"), [], |r| r.get(0))?;
    let rows = rows as u64;
    let distinct_rows: i64 = conn.query_row(
        &format!("SELECT count(*) FROM (SELECT DISTINCT * FROM {tbl})"),
        [],
        |r| r.get(0),
    )?;
    let duplicate_rows = rows.saturating_sub(distinct_rows as u64);

    // Una sola pasada con lo básico de cada columna. SUMMARIZE también calcula
    // cuartiles y desviaciones que el semáforo no usa y tarda cuatro veces más.
    let mut cols = Vec::new();
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT column_name, column_type FROM (DESCRIBE {tbl})"
        ))?;
        let mut q = stmt.query([])?;
        while let Some(r) = q.next()? {
            cols.push(ColumnProfile {
                name: r.get(0)?,
                data_type: r.get(1)?,
                nulls: 0,
                distinct_approx: 0,
                min: None,
                max: None,
                level: Level::Ok,
                issues: Vec::new(),
            });
        }
    }
    if !cols.is_empty() {
        let parts: Vec<String> = cols
            .iter()
            .map(|c| {
                let col = ident(&c.name);
                let simple = !c.data_type.contains('[')
                    && !["STRUCT", "MAP", "UNION"]
                        .iter()
                        .any(|k| c.data_type.to_ascii_uppercase().starts_with(k));
                let (min, max) = if simple {
                    (
                        format!("CAST(min({col}) AS VARCHAR)"),
                        format!("CAST(max({col}) AS VARCHAR)"),
                    )
                } else {
                    ("NULL::VARCHAR".into(), "NULL::VARCHAR".into())
                };
                format!("count({col}), {min}, {max}, CAST(approx_count_distinct({col}) AS BIGINT)")
            })
            .collect();
        let sql = format!("SELECT {} FROM {tbl}", parts.join(", "));
        conn.query_row(&sql, [], |r| {
            for (i, c) in cols.iter_mut().enumerate() {
                let non_null: i64 = r.get(i * 4)?;
                c.nulls = rows.saturating_sub(non_null.max(0) as u64);
                c.min = r.get(i * 4 + 1)?;
                c.max = r.get(i * 4 + 2)?;
                let d: Option<i64> = r.get(i * 4 + 3)?;
                c.distinct_approx = d.unwrap_or(0).max(0) as u64;
            }
            Ok(())
        })?;
    }

    let sampled = rows > SAMPLE_ROWS;
    let text_cols: Vec<String> = cols
        .iter()
        .filter(|c| c.data_type.eq_ignore_ascii_case("VARCHAR"))
        .map(|c| ident(&c.name))
        .collect();
    // La muestra se toma una sola vez y por bloques: es rápida y basta para ver tipos y espacios.
    let sample_table = ident("__muestra_calidad");
    let from = if sampled && !text_cols.is_empty() {
        conn.execute_batch(&format!(
            "CREATE OR REPLACE TEMP TABLE {sample_table} AS SELECT {} FROM {tbl} USING SAMPLE {pct:.4}% (system, 42)",
            text_cols.join(", "),
            pct = (SAMPLE_ROWS as f64 / rows as f64 * 100.0).min(100.0)
        ))?;
        sample_table.clone()
    } else {
        tbl.clone()
    };
    for c in cols.iter_mut() {
        if c.nulls > 0 {
            let pct = c.nulls as f64 / rows.max(1) as f64;
            c.issues.push(Issue {
                kind: IssueKind::Nulls,
                level: if pct > 0.2 { Level::Bad } else { Level::Warn },
                count: c.nulls,
                sampled: false,
                fix: None,
            });
        }
        if rows > 1 && c.distinct_approx == 1 && c.nulls == 0 {
            c.issues.push(Issue {
                kind: IssueKind::SingleValue,
                level: Level::Warn,
                count: rows,
                sampled: false,
                fix: None,
            });
        }
        if c.data_type.to_ascii_uppercase() == "VARCHAR" {
            let col = ident(&c.name);
            let (non_null, nums, dates, spaces): (i64, i64, i64, i64) = conn.query_row(
                &format!(
                    "SELECT count({col}),
                        count(*) FILTER (WHERE TRY_CAST(trim({col}) AS DOUBLE) IS NOT NULL),
                        count(*) FILTER (WHERE TRY_CAST(trim({col}) AS DATE) IS NOT NULL
                                           OR try_strptime(trim({col}), '%d/%m/%Y') IS NOT NULL),
                        count(*) FILTER (WHERE {col} <> trim({col}))
                     FROM {from}"
                ),
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )?;
            let non_null = non_null.max(0) as u64;
            if non_null > 0 && nums as u64 * 10 >= non_null * 9 {
                c.issues.push(Issue {
                    kind: IssueKind::NumbersAsText,
                    level: Level::Warn,
                    count: nums as u64,
                    sampled,
                    fix: Some(NodeKind::ChangeType {
                        column: c.name.clone(),
                        to: TargetType::Decimal,
                        format: None,
                    }),
                });
            } else if non_null > 0 && dates as u64 * 10 >= non_null * 9 {
                c.issues.push(Issue {
                    kind: IssueKind::DatesAsText,
                    level: Level::Warn,
                    count: dates as u64,
                    sampled,
                    fix: Some(NodeKind::ChangeType {
                        column: c.name.clone(),
                        to: TargetType::Date,
                        format: None,
                    }),
                });
            }
            if spaces > 0 {
                c.issues.push(Issue {
                    kind: IssueKind::ExtraSpaces,
                    level: Level::Warn,
                    count: spaces as u64,
                    sampled,
                    fix: Some(NodeKind::CleanText {
                        column: c.name.clone(),
                        ops: vec![TextOp::Trim, TextOp::CollapseSpaces],
                    }),
                });
            }
        }
        c.level = c
            .issues
            .iter()
            .map(|i| i.level)
            .fold(Level::Ok, |a, b| if b > a { b } else { a });
    }

    if from == sample_table {
        conn.execute_batch(&format!("DROP TABLE IF EXISTS {sample_table}"))?;
    }

    Ok(Profile {
        rows,
        duplicate_rows,
        columns: cols,
        millis: t.elapsed().as_secs_f64() * 1000.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::EngineConfig;

    #[test]
    fn detecta_problemas_tipicos() {
        let e = Engine::open(EngineConfig::default()).unwrap();
        e.execute(
            "CREATE TABLE t AS SELECT * FROM (VALUES
                (1, ' Ana', '10.5', '2026-01-02', 'x'),
                (2, 'Luis', '7', '2026-01-03', 'x'),
                (2, 'Luis', '7', '2026-01-03', 'x'),
                (3, NULL, '3', '19/12/2026', 'x')
             ) v(id, nombre, monto, fecha, fijo)",
        )
        .unwrap();
        let p = profile(&e, "t").unwrap();
        assert_eq!(p.rows, 4);
        assert_eq!(p.duplicate_rows, 1);
        let col = |n: &str| p.columns.iter().find(|c| c.name == n).unwrap();
        assert!(col("nombre")
            .issues
            .iter()
            .any(|i| i.kind == IssueKind::Nulls));
        assert!(col("nombre")
            .issues
            .iter()
            .any(|i| i.kind == IssueKind::ExtraSpaces));
        let monto = col("monto");
        assert!(monto
            .issues
            .iter()
            .any(|i| i.kind == IssueKind::NumbersAsText && i.fix.is_some()));
        assert!(col("fecha")
            .issues
            .iter()
            .any(|i| i.kind == IssueKind::DatesAsText));
        assert!(col("fijo")
            .issues
            .iter()
            .any(|i| i.kind == IssueKind::SingleValue));
        assert_eq!(col("id").level, Level::Ok);
    }

    #[test]
    fn usa_una_muestra_en_tablas_grandes() {
        let e = Engine::open(EngineConfig::default()).unwrap();
        e.execute(
            "CREATE TABLE g AS SELECT range AS id, CAST(range % 50 AS VARCHAR) AS monto_texto
             FROM range(250000)",
        )
        .unwrap();
        let p = profile(&e, "g").unwrap();
        assert_eq!(p.rows, 250_000);
        let issue = p.columns[1]
            .issues
            .iter()
            .find(|i| i.kind == IssueKind::NumbersAsText)
            .expect("debe ver números guardados como texto");
        assert!(issue.sampled);
        // La tabla de la muestra no queda en el motor.
        assert!(e
            .count("SELECT * FROM duckdb_tables() WHERE table_name = '__muestra_calidad'")
            .map(|n| n == 0)
            .unwrap());
    }
}
