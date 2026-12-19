//! Utilidades para escribir SQL seguro y legible.
//!
//! Todo nombre de columna o tabla pasa por [`ident`] y todo valor por
//! [`literal`]. El texto que escribe el usuario nunca se pega directo en la
//! consulta.

/// Nombre entre comillas dobles, con las comillas internas duplicadas.
pub fn ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// Texto entre comillas simples, con las comillas internas duplicadas.
pub fn string(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

/// Valor de un filtro o de una fórmula.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(untagged)]
pub enum Value {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
}

/// Valor escrito como literal SQL.
pub fn literal(value: &Value) -> String {
    match value {
        Value::Null => "NULL".into(),
        Value::Bool(b) => {
            if *b {
                "TRUE".into()
            } else {
                "FALSE".into()
            }
        }
        Value::Number(n) if n.is_finite() => {
            if n.fract() == 0.0 && n.abs() < 1e15 {
                format!("{}", *n as i64)
            } else {
                format!("{n}")
            }
        }
        Value::Number(_) => "NULL".into(),
        Value::Text(s) => string(s),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ident_escapa_comillas() {
        assert_eq!(ident("ciudad"), "\"ciudad\"");
        assert_eq!(ident("a\"b"), "\"a\"\"b\"");
    }

    #[test]
    fn literal_escapa_texto_malicioso() {
        let v = Value::Text("x'; DROP TABLE t; --".into());
        assert_eq!(literal(&v), "'x''; DROP TABLE t; --'");
    }

    #[test]
    fn literal_numeros() {
        assert_eq!(literal(&Value::Number(2026.0)), "2026");
        assert_eq!(literal(&Value::Number(1.5)), "1.5");
        assert_eq!(literal(&Value::Number(f64::NAN)), "NULL");
    }
}
