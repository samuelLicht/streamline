//! Pruebas de concepto de la fase 0.
//!
//! Uso:
//!   streamline-poc generar <filas> <archivo.csv>
//!   streamline-poc medir <archivo.csv> [memoria_mb] [salida.md]

use std::path::PathBuf;
use std::time::Instant;
use streamline_core::{Engine, EngineConfig};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let res = match args.get(1).map(String::as_str) {
        Some("generar") => generar(&args[2..]),
        Some("medir") => medir(&args[2..]),
        _ => Err("uso: streamline-poc generar <filas> <archivo.csv> | medir <archivo.csv> [memoria_mb] [salida.md]".into()),
    };
    if let Err(e) = res {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

fn generar(args: &[String]) -> Result<(), String> {
    let filas: u64 = args
        .first()
        .ok_or("falta el número de filas")?
        .parse()
        .map_err(|_| "filas no es un número")?;
    let salida = args.get(1).ok_or("falta el archivo de salida")?;
    let e = Engine::open(EngineConfig::default()).map_err(|e| e.to_string())?;
    let t = Instant::now();
    e.execute(&streamline_core::demo::generator_sql(filas, salida))
        .map_err(|e| e.to_string())?;
    let size = std::fs::metadata(salida).map(|m| m.len()).unwrap_or(0);
    println!(
        "Generadas {filas} filas en {:.1} s ({:.0} MB): {salida}",
        t.elapsed().as_secs_f64(),
        size as f64 / 1e6
    );
    Ok(())
}

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}

fn medir(args: &[String]) -> Result<(), String> {
    let archivo = PathBuf::from(args.first().ok_or("falta el archivo")?);
    let memoria: u64 = args
        .get(1)
        .map(|m| m.parse().unwrap_or(4096))
        .unwrap_or(4096);
    let salida = args.get(2).cloned();
    let tmp = std::env::temp_dir().join("streamline-poc-tmp");
    let path = archivo.to_string_lossy().replace('\\', "/");
    let flujo = streamline_core::demo::flow(&path);
    let mut out = String::new();
    let mut linea = |s: String| {
        println!("{s}");
        out.push_str(&s);
        out.push('\n');
    };

    linea(format!("# Resultados de las pruebas de concepto\n"));
    linea(format!(
        "- Archivo: {} ({:.0} MB)",
        archivo.display(),
        std::fs::metadata(&archivo).map(|m| m.len()).unwrap_or(0) as f64 / 1e6
    ));
    linea(format!("- Límite de memoria de DuckDB: {memoria} MB"));
    linea(format!(
        "- Sistema: {} {}\n",
        std::env::consts::OS,
        std::env::consts::ARCH
    ));

    let t = Instant::now();
    let e = Engine::open(EngineConfig {
        memory_limit_mb: memoria,
        temp_dir: Some(tmp),
        ..Default::default()
    })
    .map_err(|e| e.to_string())?;
    linea(format!(
        "- DuckDB {} abierto en {:.0} ms\n",
        e.version().unwrap_or_default(),
        ms(t)
    ));

    linea("## Prueba 2: flujo completo sobre el archivo grande".into());
    let sql = flujo.compile("orden").map_err(|e| e.to_string())?;
    let t = Instant::now();
    let filas = e
        .count(&format!(
            "SELECT * FROM read_csv('{}')",
            path.replace('\'', "''")
        ))
        .map_err(|e| e.to_string())?;
    linea(format!(
        "- Contar filas del archivo: {filas} en {:.0} ms",
        ms(t)
    ));
    let t = Instant::now();
    let p = e.page(&sql, 0, 100).map_err(|e| e.to_string())?;
    linea(format!(
        "- Quitar duplicados, filtrar, agrupar y ordenar: {} grupos en {:.0} ms",
        p.rows.len(),
        ms(t)
    ));
    let t = Instant::now();
    let p2 = e.page(&sql, 0, 100).map_err(|e| e.to_string())?;
    linea(format!(
        "- Segunda vez (archivo ya en caché del sistema): {} grupos en {:.0} ms\n",
        p2.rows.len(),
        ms(t)
    ));

    linea("## Prueba 3: vista previa de cada nodo con LIMIT 100".into());
    for id in ["leer", "dup", "filtro", "cols", "agrupar", "orden"] {
        let sql = flujo.compile(id).map_err(|e| e.to_string())?;
        let t = Instant::now();
        let p = e.page(&sql, 0, 100).map_err(|e| e.to_string())?;
        linea(format!("- {id}: {} filas en {:.0} ms", p.rows.len(), ms(t)));
    }
    linea(String::new());

    linea("## Prueba 4: páginas de 200 filas para la tabla".into());
    let base = format!("SELECT * FROM read_csv('{}')", path.replace('\'', "''"));
    let t = Instant::now();
    e.execute(&format!("CREATE TABLE vista AS {base}"))
        .map_err(|e| e.to_string())?;
    linea(format!(
        "- Cargar el archivo en una tabla del motor: {:.0} ms",
        ms(t)
    ));
    for off in [0u64, filas / 2, filas.saturating_sub(200)] {
        let t = Instant::now();
        let p = e
            .page("SELECT * FROM vista", off, 200)
            .map_err(|e| e.to_string())?;
        linea(format!(
            "- Página en la fila {off}: {} filas en {:.1} ms",
            p.rows.len(),
            ms(t)
        ));
    }

    linea(String::new());
    linea("## Prueba 5: semáforo de calidad al abrir el archivo".into());
    let t = Instant::now();
    let perfil = streamline_core::profile::profile(&e, "vista").map_err(|e| e.to_string())?;
    let avisos: usize = perfil.columns.iter().map(|c| c.issues.len()).sum();
    linea(format!(
        "- Revisar {} columnas: {avisos} avisos, {} filas repetidas, en {:.0} ms",
        perfil.columns.len(),
        perfil.duplicate_rows,
        ms(t)
    ));

    if let Some(s) = salida {
        std::fs::write(&s, &out).map_err(|e| e.to_string())?;
        println!("\nGuardado en {s}");
    }
    Ok(())
}
