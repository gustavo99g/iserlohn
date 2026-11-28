use iserlohn_core::models::SaveVersion;
use iserlohn_core::saves::FoundSave;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Instant;

/// Erros dos comandos chegam ao JavaScript como texto (o `catch` da Promise).
type CmdResult<T> = Result<T, String>;

/// Monta o cliente HTTP com o token, se houver (`Authorization: Bearer ...`).
fn authed(req: reqwest::RequestBuilder, token: &str) -> reqwest::RequestBuilder {
    if token.is_empty() {
        req
    } else {
        req.bearer_auth(token)
    }
}

/// GET /auth/check no servidor: confere a URL e o token de uma vez. Retorna "ok".
#[tauri::command]
pub async fn ping_server(server: String, token: String) -> CmdResult<String> {
    let url = format!("{}/auth/check", server.trim_end_matches('/'));
    let resp = authed(reqwest::Client::new().get(&url), &token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    match resp.status().as_u16() {
        200 => resp.text().await.map_err(|e| e.to_string()),
        401 => Err("token errado ou faltando".into()),
        code => Err(format!("servidor respondeu {code}")),
    }
}

/// Pastas onde o RetroArch costuma gravar saves neste sistema operacional.
fn default_save_dirs(rom: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    // Quando `savefile_directory` é "default", o save fica ao lado da ROM.
    if let Some(parent) = rom.parent() {
        dirs.push(parent.to_path_buf());
    }
    if cfg!(target_os = "android") {
        dirs.push(PathBuf::from("/storage/emulated/0/RetroArch/saves"));
    } else if let Some(home) = std::env::var_os("HOME") {
        dirs.push(PathBuf::from(home).join(".config/retroarch/saves"));
    }
    dirs
}

/// Procura o save da ROM nas pastas padrão e nas que vierem em `extra_dirs`.
#[tauri::command]
pub fn find_saves(rom_path: String, extra_dirs: Vec<String>) -> Vec<FoundSave> {
    let rom = PathBuf::from(&rom_path);
    let mut dirs = default_save_dirs(&rom);
    dirs.extend(extra_dirs.into_iter().map(PathBuf::from));
    iserlohn_core::saves::find_saves(&rom, &dirs)
}

/// Resultado do envio, no formato `{ "status": "uploaded", "save": {...} }`.
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum UploadOutcome {
    Uploaded {
        save: SaveVersion,
    },
    /// Outro aparelho enviou antes. `current` é o save que está no servidor.
    Conflict {
        current: SaveVersion,
    },
}

#[tauri::command]
pub async fn upload_save(
    server: String,
    token: String,
    game_id: String,
    save_path: String,
    base_hash: Option<String>,
    device: String,
    emulator: String,
) -> CmdResult<UploadOutcome> {
    let bytes = std::fs::read(&save_path).map_err(|e| format!("não li o save: {e}"))?;

    let url = format!("{}/games/{game_id}/saves", server.trim_end_matches('/'));
    let mut query = vec![("device", device), ("emulator", emulator)];
    if let Some(base) = base_hash {
        query.push(("base_hash", base));
    }

    let resp = authed(reqwest::Client::new().post(&url), &token)
        .query(&query)
        .body(bytes)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    match resp.status().as_u16() {
        200 => {
            let save = resp.json().await.map_err(|e| e.to_string())?;
            Ok(UploadOutcome::Uploaded { save })
        }
        409 => {
            let current = resp.json().await.map_err(|e| e.to_string())?;
            Ok(UploadOutcome::Conflict { current })
        }
        401 => Err("token errado ou faltando".into()),
        code => Err(format!(
            "servidor respondeu {code}: {}",
            resp.text().await.unwrap_or_default()
        )),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSession {
    pub duration_ms: u64,
    pub exit_code: Option<i32>,
}

/// Desktop: abre o RetroArch como processo e espera ele fechar.
/// No Android quem faz isso é o plugin (`launch_retroarch`).
#[tauri::command]
pub async fn launch_desktop(
    retroarch: String,
    core_path: String,
    rom_path: String,
) -> CmdResult<DesktopSession> {
    // `spawn_blocking`: `status()` trava a thread até o jogo fechar, então rodamos
    // fora das threads async para não congelar o app.
    tauri::async_runtime::spawn_blocking(move || {
        let start = Instant::now();
        let status = std::process::Command::new(&retroarch)
            .arg("-L")
            .arg(&core_path)
            .arg(&rom_path)
            .status()
            .map_err(|e| format!("não consegui abrir {retroarch}: {e}"))?;
        Ok(DesktopSession {
            duration_ms: start.elapsed().as_millis() as u64,
            exit_code: status.code(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
