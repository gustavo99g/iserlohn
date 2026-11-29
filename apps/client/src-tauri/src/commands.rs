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

/// Um item de uma pasta, para o teste de leitura do SD e da pasta do ES-DE.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
}

/// Lista uma pasta (até 500 itens). Serve para conferir se o Android deixa ler o caminho.
#[tauri::command]
pub fn list_dir(path: String) -> CmdResult<Vec<DirEntry>> {
    let rd = std::fs::read_dir(&path).map_err(|e| format!("não li {path}: {e}"))?;
    let mut out: Vec<DirEntry> = rd
        .filter_map(|e| e.ok())
        .take(500)
        .map(|e| {
            let meta = e.metadata().ok();
            DirEntry {
                name: e.file_name().to_string_lossy().into_owned(),
                is_dir: meta.as_ref().is_some_and(|m| m.is_dir()),
                size: meta.map(|m| m.len()).unwrap_or(0),
            }
        })
        .collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

/// Uma pasta de sistema dentro da pasta de ROMs, com os nomes do ES-DE: `snes`, `psx`...
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFolder {
    pub system: String,
    pub path: String,
    /// Arquivos e subpastas no primeiro nível (jogos de vários discos costumam vir em pasta).
    pub count: usize,
    /// Até 5 nomes, para conferir à vista.
    pub sample: Vec<String>,
}

/// Varre a pasta de ROMs (por exemplo `/storage/XXXX-XXXX/games`) e conta os jogos de cada sistema.
#[tauri::command]
pub fn scan_roms(root: String) -> CmdResult<Vec<SystemFolder>> {
    let roms = Path::new(&root);
    let rd = std::fs::read_dir(roms).map_err(|e| format!("não li {}: {e}", roms.display()))?;
    let mut out = Vec::new();
    for entry in rd.filter_map(|e| e.ok()) {
        if !entry.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        let path = entry.path();
        let mut names: Vec<String> = std::fs::read_dir(&path)
            .map(|rd| {
                rd.filter_map(|e| e.ok())
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    // arquivos de controle do ES-DE e ocultos não são jogos
                    .filter(|n| !n.starts_with('.') && !n.starts_with("systeminfo"))
                    .collect()
            })
            .unwrap_or_default();
        names.sort();
        out.push(SystemFolder {
            system: entry.file_name().to_string_lossy().into_owned(),
            path: path.to_string_lossy().into_owned(),
            count: names.len(),
            sample: names.into_iter().take(5).collect(),
        });
    }
    out.sort_by(|a, b| a.system.cmp(&b.system));
    Ok(out)
}

/// Biblioteca do aparelho: os jogos de cada sistema com as mídias do ES-DE.
#[tauri::command]
pub async fn scan_library(
    roms_dir: String,
    media_dir: String,
    systems: Vec<crate::library::SystemSpec>,
) -> CmdResult<Vec<crate::library::SystemGames>> {
    // Ler centenas de arquivos no SD trava a thread: roda fora das threads async.
    tauri::async_runtime::spawn_blocking(move || crate::library::scan(&roms_dir, &media_dir, &systems))
        .await
        .map_err(|e| e.to_string())?
}
