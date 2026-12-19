//! Datos y flujo de ejemplo para las pruebas y la demo.

use crate::flow::Flow;

/// Datos de ventas inventados, con duplicados y vacíos a propósito.
pub fn generator_sql(filas: u64, salida: &str) -> String {
    format!(
            "COPY (
              SELECT
                CASE WHEN i % 97 = 0 THEN i - 1 ELSE i END AS id_pedido,
                DATE '2024-01-01' + CAST(i % 1096 AS INTEGER) AS fecha,
                CAST(2024 + (i % 1096) // 366 AS INTEGER) AS anio,
                (['Bogotá','Medellín','Cali','Barranquilla','Cartagena','Bucaramanga','Tunja','Pereira','Manizales','Santa Marta'])[1 + CAST(hash(i) % 10 AS BIGINT)] AS ciudad,
                (['Hogar','Tecnología','Ropa','Alimentos','Deportes'])[1 + CAST(hash(i * 7) % 5 AS BIGINT)] AS categoria,
                CAST(1 + hash(i * 13) % 9 AS INTEGER) AS cantidad,
                CASE WHEN i % 211 = 0 THEN NULL ELSE round(5000 + (hash(i * 31) % 495000), 0) END AS total
              FROM range({filas}) t(i)
            ) TO '{}' (HEADER, DELIMITER ',')",
            salida.replace('\'', "''")
        )
}

pub fn flow(path: &str) -> Flow {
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
        .expect("flujo de demo válido")
}
