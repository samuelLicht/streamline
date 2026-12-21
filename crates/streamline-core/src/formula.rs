//! Lenguaje de fórmulas para las columnas calculadas.
//!
//! Se parece a las fórmulas de una hoja de cálculo y se traduce a SQL de
//! DuckDB. Nunca se pega el texto del usuario en el SQL: se lee, se arma un
//! árbol y solo se escriben funciones de una lista conocida, columnas entre
//! comillas y textos escapados. Así una fórmula no puede colar SQL propio.
//!
//! Ejemplos: `[precio] * 1.19`, `SI([ciudad] = "Tunja", "local", "fuera")`,
//! `REDONDEAR([total] / [cantidad], 2)`, `[nombre] & " " & [apellido]`.

use crate::sql::{ident, string};
use serde::Serialize;

/// Un error con la posición (en caracteres) donde empieza el problema.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FormulaError {
    /// Código estable que la interfaz traduce.
    pub code: &'static str,
    /// Dato para el mensaje: el nombre de la función o la columna, por ejemplo.
    pub detail: String,
    pub start: usize,
    pub end: usize,
}

impl std::fmt::Display for FormulaError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} {} ({}..{})",
            self.code, self.detail, self.start, self.end
        )
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Num(String),
    Text(String),
    Column(String),
    Name(String),
    Op(&'static str),
    LParen,
    RParen,
    Comma,
}

#[derive(Debug, Clone)]
struct Token {
    tok: Tok,
    start: usize,
    end: usize,
}

fn err(code: &'static str, detail: impl Into<String>, start: usize, end: usize) -> FormulaError {
    FormulaError {
        code,
        detail: detail.into(),
        start,
        end,
    }
}

fn lex(src: &str) -> Result<Vec<Token>, FormulaError> {
    let chars: Vec<char> = src.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let start = i;
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        let tok = match c {
            '(' => {
                i += 1;
                Tok::LParen
            }
            ')' => {
                i += 1;
                Tok::RParen
            }
            ',' | ';' => {
                i += 1;
                Tok::Comma
            }
            '[' => {
                let mut name = String::new();
                i += 1;
                loop {
                    match chars.get(i) {
                        None => return Err(err("unclosed_column", "", start, chars.len())),
                        Some(']') => {
                            i += 1;
                            break;
                        }
                        Some(ch) => {
                            name.push(*ch);
                            i += 1;
                        }
                    }
                }
                if name.trim().is_empty() {
                    return Err(err("empty_column", "", start, i));
                }
                Tok::Column(name)
            }
            '"' | '\'' => {
                let quote = c;
                let mut text = String::new();
                i += 1;
                loop {
                    match chars.get(i) {
                        None => return Err(err("unclosed_text", "", start, chars.len())),
                        Some(ch) if *ch == quote => {
                            // Dos comillas seguidas son una comilla dentro del texto.
                            if chars.get(i + 1) == Some(&quote) {
                                text.push(quote);
                                i += 2;
                            } else {
                                i += 1;
                                break;
                            }
                        }
                        Some(ch) => {
                            text.push(*ch);
                            i += 1;
                        }
                    }
                }
                Tok::Text(text)
            }
            '0'..='9' | '.' if c != '.' || chars.get(i + 1).is_some_and(|d| d.is_ascii_digit()) => {
                let mut n = String::new();
                let mut dot = false;
                while let Some(ch) = chars.get(i) {
                    if ch.is_ascii_digit() {
                        n.push(*ch);
                    } else if *ch == '.' && !dot {
                        dot = true;
                        n.push('.');
                    } else {
                        break;
                    }
                    i += 1;
                }
                Tok::Num(n)
            }
            '<' | '>' | '!' | '=' => {
                let two: String = chars[i..chars.len().min(i + 2)].iter().collect();
                let op = match two.as_str() {
                    "<=" => Some("<="),
                    ">=" => Some(">="),
                    "<>" | "!=" => Some("<>"),
                    _ => None,
                };
                if let Some(op) = op {
                    i += 2;
                    Tok::Op(op)
                } else {
                    i += 1;
                    match c {
                        '<' => Tok::Op("<"),
                        '>' => Tok::Op(">"),
                        '=' => Tok::Op("="),
                        _ => return Err(err("unexpected_char", c.to_string(), start, i)),
                    }
                }
            }
            '+' | '-' | '*' | '/' | '^' | '&' | '%' => {
                i += 1;
                Tok::Op(match c {
                    '+' => "+",
                    '-' => "-",
                    '*' => "*",
                    '/' => "/",
                    '^' => "^",
                    '&' => "&",
                    _ => "%",
                })
            }
            c if c.is_alphabetic() || c == '_' => {
                let mut name = String::new();
                while let Some(ch) = chars.get(i) {
                    if ch.is_alphanumeric() || *ch == '_' {
                        name.push(*ch);
                        i += 1;
                    } else {
                        break;
                    }
                }
                Tok::Name(name)
            }
            other => return Err(err("unexpected_char", other.to_string(), start, start + 1)),
        };
        out.push(Token { tok, start, end: i });
    }
    Ok(out)
}

/// Funciones disponibles. Cada una tiene nombre en español y en inglés.
#[derive(Debug, Serialize)]
pub struct FunctionInfo {
    pub es: &'static str,
    pub en: &'static str,
    pub min_args: usize,
    /// `usize::MAX` para "las que quieras".
    pub max_args: usize,
    /// Firma corta para la ayuda del editor, por ejemplo `SI(condición; sí; no)`.
    pub signature_es: &'static str,
    pub signature_en: &'static str,
}

macro_rules! f {
    ($es:expr, $en:expr, $min:expr, $max:expr, $ses:expr, $sen:expr) => {
        FunctionInfo {
            es: $es,
            en: $en,
            min_args: $min,
            max_args: $max,
            signature_es: $ses,
            signature_en: $sen,
        }
    };
}

pub const FUNCTIONS: &[FunctionInfo] = &[
    f!(
        "SI",
        "IF",
        3,
        3,
        "SI(condición, si es cierto, si no)",
        "IF(condition, if true, if false)"
    ),
    f!(
        "SI_VACIO",
        "IFBLANK",
        2,
        2,
        "SI_VACIO(valor, reemplazo)",
        "IFBLANK(value, replacement)"
    ),
    f!(
        "ES_VACIO",
        "ISBLANK",
        1,
        1,
        "ES_VACIO(valor)",
        "ISBLANK(value)"
    ),
    f!(
        "REDONDEAR",
        "ROUND",
        1,
        2,
        "REDONDEAR(número, decimales)",
        "ROUND(number, decimals)"
    ),
    f!("ENTERO", "INT", 1, 1, "ENTERO(número)", "INT(number)"),
    f!("ABS", "ABS", 1, 1, "ABS(número)", "ABS(number)"),
    f!("RAIZ", "SQRT", 1, 1, "RAIZ(número)", "SQRT(number)"),
    f!(
        "POTENCIA",
        "POWER",
        2,
        2,
        "POTENCIA(número, exponente)",
        "POWER(number, exponent)"
    ),
    f!(
        "MINIMO",
        "LEAST",
        2,
        usize::MAX,
        "MINIMO(a, b, ...)",
        "LEAST(a, b, ...)"
    ),
    f!(
        "MAXIMO",
        "GREATEST",
        2,
        usize::MAX,
        "MAXIMO(a, b, ...)",
        "GREATEST(a, b, ...)"
    ),
    f!("NUMERO", "NUMBER", 1, 1, "NUMERO(texto)", "NUMBER(text)"),
    f!("TEXTO", "TEXT", 1, 1, "TEXTO(valor)", "TEXT(value)"),
    f!(
        "MAYUSCULAS",
        "UPPER",
        1,
        1,
        "MAYUSCULAS(texto)",
        "UPPER(text)"
    ),
    f!(
        "MINUSCULAS",
        "LOWER",
        1,
        1,
        "MINUSCULAS(texto)",
        "LOWER(text)"
    ),
    f!("RECORTAR", "TRIM", 1, 1, "RECORTAR(texto)", "TRIM(text)"),
    f!("LARGO", "LEN", 1, 1, "LARGO(texto)", "LEN(text)"),
    f!(
        "IZQUIERDA",
        "LEFT",
        2,
        2,
        "IZQUIERDA(texto, cantidad)",
        "LEFT(text, count)"
    ),
    f!(
        "DERECHA",
        "RIGHT",
        2,
        2,
        "DERECHA(texto, cantidad)",
        "RIGHT(text, count)"
    ),
    f!(
        "REEMPLAZAR",
        "REPLACE",
        3,
        3,
        "REEMPLAZAR(texto, buscar, poner)",
        "REPLACE(text, find, put)"
    ),
    f!(
        "CONTIENE",
        "CONTAINS",
        2,
        2,
        "CONTIENE(texto, buscar)",
        "CONTAINS(text, find)"
    ),
    f!(
        "CONCATENAR",
        "CONCAT",
        1,
        usize::MAX,
        "CONCATENAR(a, b, ...)",
        "CONCAT(a, b, ...)"
    ),
    f!("HOY", "TODAY", 0, 0, "HOY()", "TODAY()"),
    f!("AÑO", "YEAR", 1, 1, "AÑO(fecha)", "YEAR(date)"),
    f!("MES", "MONTH", 1, 1, "MES(fecha)", "MONTH(date)"),
    f!("DIA", "DAY", 1, 1, "DIA(fecha)", "DAY(date)"),
    f!(
        "DIAS_ENTRE",
        "DAYS_BETWEEN",
        2,
        2,
        "DIAS_ENTRE(desde, hasta)",
        "DAYS_BETWEEN(from, to)"
    ),
];

fn fold(s: &str) -> String {
    s.to_uppercase()
        .replace('Á', "A")
        .replace('É', "E")
        .replace('Í', "I")
        .replace('Ó', "O")
        .replace('Ú', "U")
        .replace('Ñ', "N")
}

fn find_function(name: &str) -> Option<&'static FunctionInfo> {
    let n = fold(name);
    FUNCTIONS
        .iter()
        .find(|f| fold(f.es) == n || fold(f.en) == n)
}

#[derive(Debug, Clone)]
enum Expr {
    Num(String),
    Text(String),
    Bool(bool),
    Null,
    Column(String),
    Unary(&'static str, Box<Expr>),
    Binary(&'static str, Box<Expr>, Box<Expr>),
    Call(&'static FunctionInfo, Vec<Expr>),
}

struct Parser<'a> {
    toks: &'a [Token],
    pos: usize,
    len: usize,
    columns: Option<&'a [String]>,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<&Token> {
        self.toks.get(self.pos)
    }

    fn next(&mut self) -> Option<Token> {
        let t = self.toks.get(self.pos).cloned();
        self.pos += 1;
        t
    }

    fn end_err(&self) -> FormulaError {
        err("unexpected_end", "", self.len, self.len)
    }

    /// Operador binario en la posición actual y su precedencia.
    fn binary_op(&self) -> Option<(&'static str, u8)> {
        let t = self.peek()?;
        let op = match &t.tok {
            Tok::Op(o) => *o,
            Tok::Name(n) => match fold(n).as_str() {
                "O" | "OR" => "OR",
                "Y" | "AND" => "AND",
                _ => return None,
            },
            _ => return None,
        };
        let prec = match op {
            "OR" => 1,
            "AND" => 2,
            "=" | "<>" | "<" | ">" | "<=" | ">=" => 3,
            "&" => 4,
            "+" | "-" => 5,
            "*" | "/" | "%" => 6,
            "^" => 7,
            _ => return None,
        };
        Some((op, prec))
    }

    fn expr(&mut self, min_prec: u8) -> Result<Expr, FormulaError> {
        let mut left = self.unary()?;
        while let Some((op, prec)) = self.binary_op() {
            if prec < min_prec {
                break;
            }
            self.next();
            // La potencia agrupa por la derecha: 2^3^2 = 2^(3^2).
            let next_min = if op == "^" { prec } else { prec + 1 };
            let right = self.expr(next_min)?;
            left = Expr::Binary(op, Box::new(left), Box::new(right));
        }
        Ok(left)
    }

    fn unary(&mut self) -> Result<Expr, FormulaError> {
        match self.peek().map(|t| t.tok.clone()) {
            Some(Tok::Op("-")) => {
                self.next();
                Ok(Expr::Unary("-", Box::new(self.expr(7)?)))
            }
            Some(Tok::Op("+")) => {
                self.next();
                self.expr(7)
            }
            Some(Tok::Name(n)) if matches!(fold(&n).as_str(), "NO" | "NOT") => {
                self.next();
                Ok(Expr::Unary("NOT", Box::new(self.expr(3)?)))
            }
            _ => self.primary(),
        }
    }

    fn primary(&mut self) -> Result<Expr, FormulaError> {
        let t = self.next().ok_or_else(|| self.end_err())?;
        match t.tok {
            Tok::Num(n) => Ok(Expr::Num(n)),
            Tok::Text(s) => Ok(Expr::Text(s)),
            Tok::Column(c) => self.column(c, t.start, t.end),
            Tok::LParen => {
                let e = self.expr(0)?;
                match self.next() {
                    Some(Token {
                        tok: Tok::RParen, ..
                    }) => Ok(e),
                    Some(other) => Err(err("expected_paren", "", other.start, other.end)),
                    None => Err(err("unclosed_paren", "", t.start, t.end)),
                }
            }
            Tok::Name(name) => {
                let is_call = matches!(
                    self.peek(),
                    Some(Token {
                        tok: Tok::LParen,
                        ..
                    })
                );
                if is_call {
                    let f = find_function(&name)
                        .ok_or_else(|| err("unknown_function", name.clone(), t.start, t.end))?;
                    self.next();
                    let mut args = Vec::new();
                    if !matches!(
                        self.peek(),
                        Some(Token {
                            tok: Tok::RParen,
                            ..
                        })
                    ) {
                        loop {
                            args.push(self.expr(0)?);
                            match self.next() {
                                Some(Token {
                                    tok: Tok::Comma, ..
                                }) => continue,
                                Some(Token {
                                    tok: Tok::RParen, ..
                                }) => break,
                                Some(other) => {
                                    return Err(err("expected_comma", "", other.start, other.end))
                                }
                                None => return Err(err("unclosed_paren", name, t.start, t.end)),
                            }
                        }
                    } else {
                        self.next();
                    }
                    if args.len() < f.min_args || args.len() > f.max_args {
                        return Err(err("wrong_args", f.es, t.start, t.end));
                    }
                    return Ok(Expr::Call(f, args));
                }
                match fold(&name).as_str() {
                    "VERDADERO" | "TRUE" => Ok(Expr::Bool(true)),
                    "FALSO" | "FALSE" => Ok(Expr::Bool(false)),
                    "NULO" | "NULL" | "VACIO" => Ok(Expr::Null),
                    _ => self.column(name, t.start, t.end),
                }
            }
            Tok::Op(o) => Err(err("unexpected_token", o, t.start, t.end)),
            Tok::RParen => Err(err("unexpected_token", ")", t.start, t.end)),
            Tok::Comma => Err(err("unexpected_token", ",", t.start, t.end)),
        }
    }

    fn column(&self, name: String, start: usize, end: usize) -> Result<Expr, FormulaError> {
        if let Some(cols) = self.columns {
            if !cols.iter().any(|c| c == &name) {
                // Acepta la columna aunque cambien mayúsculas, y la escribe bien.
                if let Some(c) = cols
                    .iter()
                    .find(|c| c.to_lowercase() == name.to_lowercase())
                {
                    return Ok(Expr::Column(c.clone()));
                }
                return Err(err("unknown_column", name, start, end));
            }
        }
        Ok(Expr::Column(name))
    }
}

fn emit(e: &Expr) -> String {
    match e {
        Expr::Num(n) => n.clone(),
        Expr::Text(s) => string(s),
        Expr::Bool(b) => if *b { "TRUE" } else { "FALSE" }.into(),
        Expr::Null => "NULL".into(),
        Expr::Column(c) => ident(c),
        Expr::Unary(op, x) => match *op {
            "NOT" => format!("(NOT {})", emit(x)),
            _ => format!("(-{})", emit(x)),
        },
        Expr::Binary(op, a, b) => {
            let (a, b) = (emit(a), emit(b));
            match *op {
                "&" => format!("concat({a}, {b})"),
                "^" => format!("power({a}, {b})"),
                op => format!("({a} {op} {b})"),
            }
        }
        Expr::Call(f, args) => {
            let a: Vec<String> = args.iter().map(emit).collect();
            let text = |x: &str| format!("CAST({x} AS VARCHAR)");
            match f.en {
                "IF" => format!("(CASE WHEN {} THEN {} ELSE {} END)", a[0], a[1], a[2]),
                "IFBLANK" => format!("coalesce({}, {})", a[0], a[1]),
                "ISBLANK" => format!("({} IS NULL)", a[0]),
                "ROUND" => format!(
                    "round({}, {})",
                    a[0],
                    a.get(1).cloned().unwrap_or_else(|| "0".into())
                ),
                "INT" => format!("TRY_CAST(floor({}) AS BIGINT)", a[0]),
                "ABS" => format!("abs({})", a[0]),
                "SQRT" => format!("sqrt({})", a[0]),
                "POWER" => format!("power({}, {})", a[0], a[1]),
                "LEAST" => format!("least({})", a.join(", ")),
                "GREATEST" => format!("greatest({})", a.join(", ")),
                "NUMBER" => format!("TRY_CAST(trim({}) AS DOUBLE)", text(&a[0])),
                "TEXT" => text(&a[0]),
                "UPPER" => format!("upper({})", text(&a[0])),
                "LOWER" => format!("lower({})", text(&a[0])),
                "TRIM" => format!("trim({})", text(&a[0])),
                "LEN" => format!("length({})", text(&a[0])),
                "LEFT" => format!("left({}, {})", text(&a[0]), a[1]),
                "RIGHT" => format!("right({}, {})", text(&a[0]), a[1]),
                "REPLACE" => format!("replace({}, {}, {})", text(&a[0]), text(&a[1]), text(&a[2])),
                "CONTAINS" => format!("contains({}, {})", text(&a[0]), text(&a[1])),
                "CONCAT" => format!("concat({})", a.join(", ")),
                "TODAY" => "current_date".into(),
                "YEAR" => format!("year({})", a[0]),
                "MONTH" => format!("month({})", a[0]),
                "DAY" => format!("day({})", a[0]),
                "DAYS_BETWEEN" => format!("date_diff('day', {}, {})", a[0], a[1]),
                other => unreachable!("función sin traducir: {other}"),
            }
        }
    }
}

/// Traduce una fórmula a una expresión SQL. Si se pasan las columnas que
/// llegan al nodo, también avisa cuando una columna no existe.
pub fn to_sql(src: &str, columns: Option<&[String]>) -> Result<String, FormulaError> {
    let toks = lex(src)?;
    let len = src.chars().count();
    if toks.is_empty() {
        return Err(err("empty", "", 0, 0));
    }
    let mut p = Parser {
        toks: &toks,
        pos: 0,
        len,
        columns,
    };
    let e = p.expr(0)?;
    if let Some(t) = p.peek() {
        return Err(err("unexpected_token", "", t.start, t.end));
    }
    Ok(emit(&e))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sql(s: &str) -> String {
        to_sql(s, None).unwrap()
    }

    #[test]
    fn aritmetica_y_precedencia() {
        assert_eq!(sql("[precio] * 1.19"), "(\"precio\" * 1.19)");
        assert_eq!(sql("1 + 2 * 3"), "(1 + (2 * 3))");
        assert_eq!(sql("(1 + 2) * 3"), "((1 + 2) * 3)");
        assert_eq!(sql("2 ^ 3 ^ 2"), "power(2, power(3, 2))");
        assert_eq!(sql("-[a] + 1"), "((-\"a\") + 1)");
    }

    #[test]
    fn funciones_en_espanol_e_ingles() {
        assert_eq!(
            sql("SI([ciudad] = \"Tunja\", \"local\", \"fuera\")"),
            "(CASE WHEN (\"ciudad\" = 'Tunja') THEN 'local' ELSE 'fuera' END)"
        );
        assert_eq!(
            sql("if(ciudad = 'Tunja'; 1; 0)"),
            sql("SI([ciudad] = \"Tunja\", 1, 0)")
        );
        assert_eq!(sql("año([fecha])"), "year(\"fecha\")");
        assert_eq!(sql("redondear([x])"), "round(\"x\", 0)");
        assert_eq!(
            sql("[a] & \" \" & [b]"),
            "concat(concat(\"a\", ' '), \"b\")"
        );
    }

    #[test]
    fn logica() {
        assert_eq!(
            sql("[a] > 1 y no [b] = 2 o [c]"),
            "(((\"a\" > 1) AND (NOT (\"b\" = 2))) OR \"c\")"
        );
    }

    #[test]
    fn no_deja_colar_sql() {
        // Todo texto termina escapado y toda columna entre comillas.
        assert_eq!(sql("\"x'); DROP TABLE t; --\""), "'x''); DROP TABLE t; --'");
        assert_eq!(sql("[a\"b]"), "\"a\"\"b\"");
        assert!(to_sql("1; DROP TABLE t", None).is_err());
        assert!(to_sql("read_csv('x')", None).is_err());
    }

    #[test]
    fn errores_con_posicion() {
        let e = to_sql("[precio] * ", None).unwrap_err();
        assert_eq!(e.code, "unexpected_end");
        let e = to_sql("REDONDEAR([a], 1, 2)", None).unwrap_err();
        assert_eq!((e.code, e.start, e.end), ("wrong_args", 0, 9));
        let e = to_sql("FOO(1)", None).unwrap_err();
        assert_eq!(e.code, "unknown_function");
        let e = to_sql("SI([a] > 1, \"x\"", None).unwrap_err();
        assert_eq!(e.code, "unclosed_paren");
        let cols = vec!["precio".to_string()];
        let e = to_sql("[precio] + [iva]", Some(&cols)).unwrap_err();
        assert_eq!(
            (e.code, e.detail.as_str(), e.start),
            ("unknown_column", "iva", 11)
        );
        assert_eq!(to_sql("[PRECIO]", Some(&cols)).unwrap(), "\"precio\"");
    }
}
