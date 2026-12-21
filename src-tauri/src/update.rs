//! Botón "Buscar actualizaciones".
//!
//! Cada versión se publica como release en GitHub con su instalador y la
//! huella SHA-256 del instalador. El botón pregunta a GitHub cuál es la
//! última versión, baja el instalador, revisa la huella y lo abre. La app solo
//! se conecta a internet cuando el usuario toca el botón.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;

const REPO: &str = "samuelLicht/streamline";
const AGENT: &str = concat!("STREAMLINE/", env!("CARGO_PKG_VERSION"));
/// Tope de tamaño del instalador; el actual pesa unos 14 MB.
const MAX_BYTES: u64 = 200 * 1024 * 1024;

#[derive(Serialize, Clone)]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    pub available: bool,
    /// Qué trae la versión nueva, tal como está en la release.
    pub notes: String,
    /// Nombre del instalador en la release, por ejemplo `STREAMLINE_0.3.0_x64-setup.exe`.
    pub asset: Option<String>,
    pub tag: String,
}

/// "v0.3.0" o "0.3.0" → [0, 3, 0]. Solo números: una etiqueta rara no es versión.
fn parse_version(v: &str) -> Option<Vec<u64>> {
    let v = v.strip_prefix('v').unwrap_or(v);
    let parts: Option<Vec<u64>> = v.split('.').map(|p| p.parse().ok()).collect();
    parts.filter(|p| !p.is_empty() && p.len() <= 4)
}

fn newer(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// Solo acepta el instalador de Windows con el nombre que deja el CI.
fn valid_asset(name: &str) -> bool {
    name.strip_prefix("STREAMLINE_")
        .and_then(|r| r.strip_suffix("_x64-setup.exe"))
        .is_some_and(|v| parse_version(v).is_some())
}

/// Dirección de descarga armada aquí, no copiada de la respuesta de GitHub.
fn download_url(tag: &str, name: &str) -> String {
    format!("https://github.com/{REPO}/releases/download/{tag}/{name}")
}

/// Usa los certificados del sistema (los mismos de Windows y el navegador),
/// así funciona también en redes que revisan el tráfico con su propio certificado.
fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                .build(),
        )
        .timeout_global(Some(std::time::Duration::from_secs(300)))
        .build()
        .into()
}

fn get(url: &str) -> Result<ureq::http::Response<ureq::Body>, String> {
    agent()
        .get(url)
        .header("User-Agent", AGENT)
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| match e {
            ureq::Error::StatusCode(404) => {
                "todavía no hay versiones publicadas en GitHub".to_string()
            }
            e => format!("no se pudo conectar con GitHub: {e}"),
        })
}

fn read_limited(resp: ureq::http::Response<ureq::Body>, max: u64) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    resp.into_body()
        .into_reader()
        .take(max + 1)
        .read_to_end(&mut out)
        .map_err(|e| format!("la descarga se cortó: {e}"))?;
    if out.len() as u64 > max {
        return Err("el archivo es más grande de lo esperado".into());
    }
    Ok(out)
}

fn check_blocking(current: String) -> Result<UpdateInfo, String> {
    let resp = get(&format!(
        "https://api.github.com/repos/{REPO}/releases/latest"
    ))?;
    let body = read_limited(resp, 2 * 1024 * 1024)?;
    let json: serde_json::Value = serde_json::from_slice(&body)
        .map_err(|_| "GitHub respondió algo inesperado".to_string())?;
    let tag = json["tag_name"].as_str().unwrap_or_default().to_string();
    if parse_version(&tag).is_none() {
        return Err("la última versión publicada no tiene un número válido".into());
    }
    let asset = json["assets"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| a["name"].as_str())
        .find(|n| valid_asset(n))
        .map(String::from);
    let latest = tag.trim_start_matches('v').to_string();
    Ok(UpdateInfo {
        available: newer(&latest, &current) && asset.is_some(),
        current,
        latest,
        notes: json["body"]
            .as_str()
            .unwrap_or_default()
            .chars()
            .take(4000)
            .collect(),
        asset,
        tag,
    })
}

#[tauri::command]
pub async fn update_check(app: tauri::AppHandle) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || check_blocking(current))
        .await
        .map_err(|e| e.to_string())?
}

/// Baja el instalador de la versión `tag`, revisa su huella SHA-256 y lo abre
/// en modo pasivo. El instalador cierra la app, la actualiza y la vuelve a abrir.
#[tauri::command]
pub async fn update_install(
    app: tauri::AppHandle,
    tag: String,
    asset: String,
) -> Result<(), String> {
    if parse_version(&tag).is_none() || !valid_asset(&asset) {
        return Err("esa versión no es válida".into());
    }
    let current = app.package_info().version.to_string();
    if !newer(&tag, &current) {
        return Err("ya tienes esa versión o una más nueva".into());
    }
    let path =
        tauri::async_runtime::spawn_blocking(move || -> Result<std::path::PathBuf, String> {
            let exe = read_limited(get(&download_url(&tag, &asset))?, MAX_BYTES)?;
            let sums = read_limited(get(&download_url(&tag, &format!("{asset}.sha256")))?, 4096)?;
            let expected = String::from_utf8_lossy(&sums)
                .split_whitespace()
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase();
            let actual = Sha256::digest(&exe)
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>();
            if expected.len() != 64 || expected != actual {
                return Err(
                    "el instalador bajado no coincide con su huella; no se instaló nada".into(),
                );
            }
            let dir = std::env::temp_dir().join("streamline-actualizacion");
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let path = dir.join(&asset);
            std::fs::write(&path, exe).map_err(|e| e.to_string())?;
            Ok(path)
        })
        .await
        .map_err(|e| e.to_string())??;

    if !cfg!(windows) {
        return Err(format!(
            "el instalador quedó en {}; la instalación automática es solo para Windows",
            path.display()
        ));
    }
    // /P: instalación pasiva (solo barra de progreso), /UPDATE: actualiza
    // sobre la versión instalada, /R: vuelve a abrir la app al terminar.
    std::process::Command::new(&path)
        .args(["/P", "/UPDATE", "/R"])
        .spawn()
        .map_err(|e| format!("no se pudo abrir el instalador: {e}"))?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compara_versiones() {
        assert!(newer("0.3.0", "0.2.0"));
        assert!(newer("v0.10.0", "0.9.9"));
        assert!(!newer("0.2.0", "0.2.0"));
        assert!(!newer("0.1.9", "0.2.0"));
        assert!(!newer("latest", "0.2.0"));
    }

    #[test]
    fn solo_acepta_el_instalador_esperado() {
        assert!(valid_asset("STREAMLINE_0.3.0_x64-setup.exe"));
        assert!(!valid_asset("STREAMLINE_0.3.0_x64-setup.exe.sha256"));
        assert!(!valid_asset("otra-cosa.exe"));
        assert!(!valid_asset("STREAMLINE_../../x_x64-setup.exe"));
        assert_eq!(
            download_url("v0.3.0", "STREAMLINE_0.3.0_x64-setup.exe"),
            "https://github.com/samuelLicht/streamline/releases/download/v0.3.0/STREAMLINE_0.3.0_x64-setup.exe"
        );
    }
}
