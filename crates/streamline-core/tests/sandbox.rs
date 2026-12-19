//! Prueba 7: DuckDB solo puede leer los archivos que el usuario eligió.

use std::time::Instant;
use streamline_core::{Engine, EngineConfig};

fn csv(dir: &std::path::Path, name: &str) -> std::path::PathBuf {
    let p = dir.join(name);
    std::fs::write(&p, "a,b\n1,2\n3,4\n").unwrap();
    p
}

fn q(p: &std::path::Path) -> String {
    format!(
        "SELECT * FROM read_csv('{}')",
        p.to_string_lossy().replace('\\', "/")
    )
}

#[test]
fn solo_lee_lo_permitido() {
    let dir = tempfile::tempdir().unwrap();
    let elegido = csv(dir.path(), "elegido.csv");
    let otro = csv(dir.path(), "otro.csv");
    let t = Instant::now();
    let e = Engine::open(EngineConfig {
        allowed_paths: Some(vec![elegido.clone()]),
        ..Default::default()
    })
    .unwrap();
    eprintln!(
        "abrir motor con lista de permitidos: {:.1} ms",
        t.elapsed().as_secs_f64() * 1000.0
    );

    assert_eq!(e.count(&q(&elegido)).unwrap(), 2);
    assert!(
        e.count(&q(&otro)).is_err(),
        "no debe leer un archivo que no se eligió"
    );

    // No se puede ampliar la lista después de cerrar el acceso externo.
    assert!(e.execute("SET enable_external_access = true").is_err());
    let otro_txt = otro.to_string_lossy().replace('\\', "/");
    assert!(e
        .execute(&format!("SET allowed_paths = ['{otro_txt}']"))
        .is_err());

    // Tampoco puede escribir fuera de lo permitido.
    let fuera = dir
        .path()
        .join("fuera.csv")
        .to_string_lossy()
        .replace('\\', "/");
    assert!(e.execute(&format!("COPY (SELECT 1) TO '{fuera}'")).is_err());
}

#[test]
fn sin_lista_lee_normalmente() {
    let dir = tempfile::tempdir().unwrap();
    let a = csv(dir.path(), "a.csv");
    let e = Engine::open(EngineConfig::default()).unwrap();
    assert_eq!(e.count(&q(&a)).unwrap(), 2);
}
