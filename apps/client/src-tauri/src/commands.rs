use iserlohn_core::models::SaveVersion;
use iserlohn_core::saves::FoundSave;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Instant;

/// Erros dos comandos chegam ao JavaScript como texto (o `catch` da Promise).
type CmdResult<T> = Result<T, String>;

/// Monta o cliente HTTP com o token, se houver (`Authorization: Bearer ...`).
pub(crate) fn authed(req: reqwest::RequestBuilder, token: &str) -> reqwest::RequestBuilder {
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
    let resp = authed(crate::sync::client().get(&url), &token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    match resp.status().as_u16() {
        200 => resp.text().await.map_err(|e| e.to_string()),
        401 => Err("token errado ou faltando".into()),
        code => Err(format!("servidor respondeu {code}")),
    }
}

/// Memória interna do aparelho. Fora do Android, `ISERLOHN_STORAGE` aponta outra pasta (testes).
fn storage() -> PathBuf {
    if !cfg!(target_os = "android")
        && let Some(dir) = std::env::var_os("ISERLOHN_STORAGE")
    {
        return PathBuf::from(dir);
    }
    PathBuf::from("/storage/emulated/0")
}

/// Pastas onde o RetroArch costuma gravar saves neste sistema operacional.
pub(crate) fn default_save_dirs(rom: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    // Quando `savefile_directory` é "default", o save fica ao lado da ROM.
    if let Some(parent) = rom.parent() {
        dirs.push(parent.to_path_buf());
    }
    if cfg!(target_os = "android") {
        dirs.push(storage().join("RetroArch/saves"));
    } else if let Some(home) = std::env::var_os("HOME") {
        dirs.push(PathBuf::from(home).join(".config/retroarch/saves"));
    }
    dirs
}

/// O `retroarch.cfg`, quando o Android deixa ler: na pasta do RetroArch ou na de dados do app.
pub(crate) fn retroarch_cfg() -> Option<String> {
    let root = storage();
    let mut files = vec![
        root.join("RetroArch/retroarch.cfg"),
        root.join("Android/data/com.retroarch.aarch64/files/retroarch.cfg"),
        root.join("Android/data/com.retroarch/files/retroarch.cfg"),
    ];
    if !cfg!(target_os = "android")
        && let Some(home) = std::env::var_os("HOME")
    {
        files.push(PathBuf::from(home).join(".config/retroarch/retroarch.cfg"));
    }
    files.iter().find_map(|f| std::fs::read_to_string(f).ok())
}

/// Procura o save da ROM nas pastas padrão e nas que vierem em `extra_dirs`.
#[tauri::command(async)]
pub fn find_saves(rom_path: String, extra_dirs: Vec<String>) -> Vec<FoundSave> {
    let rom = PathBuf::from(&rom_path);
    let mut dirs = default_save_dirs(&rom);
    dirs.extend(extra_dirs.into_iter().map(PathBuf::from));
    iserlohn_core::saves::find_saves(&rom, &dirs)
}

/// Saves e save states de um jogo, cada lista do mais novo para o mais antigo.
#[derive(Serialize)]
pub struct GameSaves {
    pub(crate) saves: Vec<FoundSave>,
    pub(crate) states: Vec<FoundSave>,
    /// Nome para mostrar de alguns itens (save do PPSSPP, slot do state), por caminho.
    pub(crate) labels: std::collections::HashMap<String, String>,
    /// Códigos de disco achados pelos states que mudaram desde `since_ms`, para o app guardar.
    serials: Vec<String>,
}

/// Pastas onde o RetroArch costuma gravar os save states.
pub(crate) fn default_state_dirs(rom: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(parent) = rom.parent() {
        dirs.push(parent.to_path_buf());
    }
    if cfg!(target_os = "android") {
        dirs.push(storage().join("RetroArch/states"));
    } else if let Some(home) = std::env::var_os("HOME") {
        dirs.push(PathBuf::from(home).join(".config/retroarch/states"));
    }
    dirs
}

/// Pastas de cartões de memória do DuckStation. No Android, a pasta de dados padrão fica em
/// `Android/data` (que o Android 11+ pode esconder dos outros apps); quem muda a pasta de dados
/// nas configurações dele costuma usar uma pasta "DuckStation" na raiz da memória interna.
pub(crate) fn duckstation_card_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(target_os = "android") {
        let root = storage();
        dirs.push(root.join("Android/data/com.github.stenzek.duckstation/files/memcards"));
        if let Ok(rd) = std::fs::read_dir(&root) {
            for e in rd.flatten() {
                if e.file_name()
                    .to_string_lossy()
                    .to_lowercase()
                    .contains("duck")
                {
                    dirs.push(e.path().join("memcards"));
                }
            }
        }
    } else if let Some(home) = std::env::var_os("HOME") {
        let home = PathBuf::from(home);
        dirs.push(home.join(".local/share/duckstation/memcards"));
        dirs.push(home.join("Documents/DuckStation/memcards"));
    }
    dirs
}

/// Pastas da memória interna cujo nome contém algum destes pedaços, com `sub` no fim
/// (por exemplo `ARMSX2/memcards`, para quem mudou a pasta de dados do emulador).
fn root_dirs_with(parts: &[&str], sub: &str) -> Vec<PathBuf> {
    let root = storage();
    let Ok(rd) = std::fs::read_dir(&root) else {
        return Vec::new();
    };
    rd.flatten()
        .filter(|e| {
            let n = e.file_name().to_string_lossy().to_lowercase();
            parts.iter().any(|p| n.contains(p))
        })
        .map(|e| e.path().join(sub))
        .collect()
}

/// Pastas `PSP` do PPSSPP: a da raiz (padrão) e a dos dados do app (versões novas).
pub(crate) fn ppsspp_dirs() -> Vec<PathBuf> {
    let root = storage();
    vec![
        root.join("PSP"),
        root.join("Android/data/org.ppsspp.ppsspp/files/PSP"),
        root.join("Android/data/org.ppsspp.ppssppgold/files/PSP"),
    ]
}

/// Pastas de cartões de memória do ARMSX2 e do NetherSX2 (PCSX2).
pub(crate) fn pcsx2_card_dirs() -> Vec<PathBuf> {
    let root = storage().join("Android/data");
    let mut dirs: Vec<PathBuf> = [
        "com.armsx2",
        "come.nanodata.armsx2",
        "com.armsx2.nightly",
        "xyz.aethersx2.tturnip",
        "xyz.aethersx2.cturnip",
        "xyz.aethersx2.android",
    ]
    .iter()
    .map(|p| root.join(p).join("files/memcards"))
    .collect();
    dirs.extend(root_dirs_with(
        &["armsx2", "nethersx2", "aethersx2"],
        "memcards",
    ));
    dirs
}

/// A pasta `sub` ao lado de cada pasta de cartões (`memcards` vira `savestates`, por exemplo).
pub(crate) fn sibling_dirs(card_dirs: &[PathBuf], sub: &str) -> Vec<PathBuf> {
    card_dirs
        .iter()
        .filter_map(|d| d.parent().map(|p| p.join(sub)))
        .collect()
}

fn to_labels(labels: Vec<(PathBuf, String)>) -> std::collections::HashMap<String, String> {
    labels
        .into_iter()
        .map(|(p, l)| (p.to_string_lossy().into_owned(), l))
        .collect()
}

/// Saves e save states do jogo, conforme o emulador que abre ele (`emulator`, id do manifesto):
/// RetroArch (padrão) nas pastas dele; DuckStation pelos cartões de memória (achados pelo título,
/// `names`); PPSSPP pelo título no `PARAM.SFO`; ARMSX2 e NetherSX2 pelos cartões, que são de todos
/// os jogos. Os states do DuckStation e do PCSX2 usam o código do disco: entram os de `serials` e
/// os que mudaram desde `since_ms`. Os outros emuladores ainda não têm onde procurar.
#[tauri::command]
pub async fn game_saves(
    rom_path: String,
    emulator: Option<String>,
    names: Option<Vec<String>>,
    serials: Option<Vec<String>>,
    since_ms: Option<u64>,
    discs: Option<Vec<String>>,
) -> GameSaves {
    let rom = PathBuf::from(&rom_path);
    let mut names = names.unwrap_or_default();
    if let Some(stem) = rom.file_stem() {
        names.push(stem.to_string_lossy().into_owned());
    }
    // Códigos do disco: os que o app já guardou e, nos emuladores que usam o código, os lidos do
    // SYSTEM.CNF de cada disco.
    let emu = emulator.as_deref().unwrap_or("retroarch");
    let by_code = matches!(emu, "duckstation" | "armsx2" | "nethersx2");
    let mut serials = serials.unwrap_or_default();
    let discs = if by_code {
        discs.unwrap_or_default()
    } else {
        Vec::new()
    };
    for disc in std::iter::once(&rom_path)
        .chain(discs.iter())
        .filter(|_| by_code)
    {
        if let Some(s) = iserlohn_core::saves::disc_serial(Path::new(disc))
            && !serials.contains(&s) {
                serials.push(s);
            }
    }
    // DuckStation: o cabeçalho dos states tem o título, então acha os códigos mesmo sem imagem legível.
    if emu == "duckstation" {
        let dirs = sibling_dirs(&duckstation_card_dirs(), "savestates");
        for s in iserlohn_core::saves::duckstation_serials(&names, &dirs) {
            if !serials.contains(&s) {
                serials.push(s);
            }
        }
    }
    let serials = serials;
    let by_serial = |dirs: Vec<PathBuf>| {
        let (states, labels, learned) =
            iserlohn_core::saves::find_serial_states(&dirs, &serials, since_ms);
        (states, to_labels(labels), learned)
    };
    let empty = || GameSaves {
        saves: Vec::new(),
        states: Vec::new(),
        labels: Default::default(),
        serials: Vec::new(),
    };
    match emu {
        "retroarch" => GameSaves {
            saves: iserlohn_core::saves::find_saves(&rom, &default_save_dirs(&rom)),
            states: iserlohn_core::saves::find_states(&rom, &default_state_dirs(&rom)),
            ..empty()
        },
        "duckstation" => {
            let (states, labels, serials) =
                by_serial(sibling_dirs(&duckstation_card_dirs(), "savestates"));
            GameSaves {
                saves: iserlohn_core::saves::find_memcards(
                    &names
                        .iter()
                        .chain(serials.iter())
                        .cloned()
                        .collect::<Vec<_>>(),
                    &duckstation_card_dirs(),
                ),
                states,
                labels,
                serials,
            }
        }
        "ppsspp" => {
            let (saves, states, labels) = iserlohn_core::saves::find_ppsspp(&names, &ppsspp_dirs());
            GameSaves {
                saves,
                states,
                labels: to_labels(labels),
                serials: Vec::new(),
            }
        }
        "armsx2" | "nethersx2" => {
            let (states, labels, serials) = by_serial(sibling_dirs(&pcsx2_card_dirs(), "sstates"));
            GameSaves {
                saves: iserlohn_core::saves::find_ps2_cards(&pcsx2_card_dirs()),
                states,
                labels,
                serials,
            }
        }
        _ => empty(),
    }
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

    let resp = authed(crate::sync::client().post(&url), &token)
        .query(&query)
        .timeout(crate::sync::transfer_time(bytes.len() as u64))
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
#[tauri::command(async)]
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
    out.sort_by_key(|a| a.name.to_lowercase());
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
#[tauri::command(async)]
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
    app: tauri::AppHandle,
    roms_dir: String,
    media_dir: String,
    systems: Vec<crate::library::SystemSpec>,
) -> CmdResult<Vec<crate::library::SystemGames>> {
    // Ler centenas de arquivos no SD trava a thread: roda fora das threads async.
    let own = own_media_dir(&app).ok();
    tauri::async_runtime::spawn_blocking(move || {
        crate::library::scan(&roms_dir, &media_dir, own.as_deref(), &systems)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Miniatura pronta de uma imagem, com a proporção da original.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Thumb {
    pub path: String,
    pub width: u32,
    pub height: u32,
}

/// No máximo 3 miniaturas sendo geradas ao mesmo tempo, para não disputar o SD e a memória.
static THUMB_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(3);

/// Onde o scraper próprio guarda as artes (memória interna do app).
fn own_media_dir(app: &tauri::AppHandle) -> CmdResult<PathBuf> {
    use tauri::Manager;
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("media"))
}

/// Baixa as artes que faltam de um jogo (RetroAchievements, libretro, IGDB e SteamGridDB).
#[tauri::command]
pub async fn scrape_game(
    app: tauri::AppHandle,
    mut req: crate::scraper::ScrapeRequest,
) -> CmdResult<crate::scraper::ScrapeResult> {
    let dir = own_media_dir(&app)?;
    req.cache = cache_dir(&app)?;
    Ok(crate::scraper::scrape(&dir, req).await)
}

/// As capas que as fontes têm para o jogo (tela "Capas").
#[tauri::command]
pub async fn cover_options(
    app: tauri::AppHandle,
    mut req: crate::scraper::ScrapeRequest,
) -> CmdResult<crate::scraper::CoverOptions> {
    req.cache = cache_dir(&app)?;
    Ok(crate::scraper::cover_options(req).await)
}

/// Baixa a capa escolhida e troca a do jogo. Devolve o caminho do arquivo novo.
#[tauri::command]
pub async fn set_cover(
    app: tauri::AppHandle,
    system: String,
    stem: String,
    url: String,
    name: Option<String>,
) -> CmdResult<String> {
    let dir = own_media_dir(&app)?;
    crate::scraper::set_cover(&dir, &system, &stem, &url, name.as_deref()).await
}

/// Busca o jogo por nome (RetroAchievements, IGDB, SteamGridDB) e devolve os resultados para escolher.
#[tauri::command]
pub async fn scrape_search(
    app: tauri::AppHandle,
    mut req: crate::scraper::ScrapeRequest,
) -> CmdResult<crate::scraper::SearchResult> {
    req.cache = cache_dir(&app)?;
    Ok(crate::scraper::search(req).await)
}

/// Conquistas do RetroAchievements do jogo, com o progresso do usuário. `None`: o jogo não está lá.
#[tauri::command]
pub async fn ra_progress(
    app: tauri::AppHandle,
    key: String,
    user: String,
    system: String,
    rom_path: String,
    name: String,
) -> CmdResult<Option<crate::sources::Cheevos>> {
    if key.is_empty() {
        return Ok(None);
    }
    crate::sources::ra_progress(
        crate::scraper::client(),
        &key,
        user.trim(),
        &system,
        Path::new(&rom_path),
        &name,
        &cache_dir(&app)?,
    )
    .await
}

/// Um arquivo achado nas pastas de BIOS.
#[derive(Serialize)]
pub struct BiosFile {
    name: String,
    size: u64,
}

/// Uma pasta de BIOS: se deu para ler (o Android esconde `Android/data` dos outros apps) e os arquivos.
#[derive(Serialize)]
pub struct BiosDir {
    dir: String,
    readable: bool,
    files: Vec<BiosFile>,
}

/// Arquivos nas pastas de BIOS (e uma subpasta abaixo, como `system/dc`), para a tela Emuladores
/// dizer se a BIOS de cada sistema está na pasta que cada emulador lê.
#[tauri::command]
pub async fn find_bios(dirs: Vec<String>) -> Vec<BiosDir> {
    fn walk(dir: &Path, depth: u32, out: &mut Vec<BiosFile>) -> bool {
        let Ok(rd) = std::fs::read_dir(dir) else {
            return false;
        };
        for e in rd.flatten() {
            let Ok(meta) = e.metadata() else { continue };
            if meta.is_dir() {
                if depth > 0 {
                    walk(&e.path(), depth - 1, out);
                }
            } else {
                out.push(BiosFile {
                    name: e.file_name().to_string_lossy().into_owned(),
                    size: meta.len(),
                });
            }
        }
        true
    }
    dirs.into_iter()
        .map(|dir| {
            let mut files = Vec::new();
            let readable = walk(Path::new(&dir), 1, &mut files);
            BiosDir {
                dir,
                readable,
                files,
            }
        })
        .collect()
}

fn cache_dir(app: &tauri::AppHandle) -> CmdResult<PathBuf> {
    use tauri::Manager;
    app.path().app_cache_dir().map_err(|e| e.to_string())
}

/// Apaga as artes baixadas pelo scraper (as do ES-DE ficam).
#[tauri::command(async)]
pub fn clear_scraped(app: tauri::AppHandle) -> CmdResult<()> {
    let dir = own_media_dir(&app)?;
    match std::fs::remove_dir_all(&dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Gera (ou reaproveita) uma miniatura JPEG da imagem em `path`, com `width` px de largura.
/// Fica no cache do app, com nome tirado do caminho, da data e da largura: trocar a capa gera outra.
#[tauri::command]
/// `blur`: para fundo de imagem pequena. Sai com `width` px já desfocada, então esticar na tela
/// fica suave (uma miniatura minúscula esticada pela WebView mostrava blocos).
pub async fn thumbnail(
    app: tauri::AppHandle,
    path: String,
    width: u32,
    blur: Option<bool>,
) -> CmdResult<Thumb> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("thumbs");
    let _slot = THUMB_SLOTS.acquire().await.map_err(|e| e.to_string())?;
    let blur = blur.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || make_thumb(&path, width, blur, &dir))
        .await
        .map_err(|e| e.to_string())?
}

fn make_thumb(path: &str, width: u32, blur: bool, dir: &Path) -> CmdResult<Thumb> {
    use std::hash::{Hash, Hasher};
    let modified = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .map_err(|e| e.to_string())?
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut h = std::collections::hash_map::DefaultHasher::new();
    // "v2": o desfoque ficou mais leve, as miniaturas desfocadas antigas não servem mais.
    (path, modified, width, blur, if blur { "v2" } else { "" }).hash(&mut h);
    let key = format!("{:016x}", h.finish());
    let out = dir.join(format!("{key}.jpg"));
    let size_file = dir.join(format!("{key}.size"));

    if let (true, Ok(size)) = (out.exists(), std::fs::read_to_string(&size_file))
        && let Some((w, hh)) = size.trim().split_once('x')
            && let (Ok(w), Ok(hh)) = (w.parse(), hh.parse()) {
                return Ok(Thumb {
                    path: out.to_string_lossy().into_owned(),
                    width: w,
                    height: hh,
                });
            }

    let img = image::ImageReader::open(path)
        .map_err(|e| e.to_string())?
        .with_guessed_format()
        .map_err(|e| e.to_string())?
        .decode()
        .map_err(|e| e.to_string())?;
    let (w, hh) = (img.width(), img.height());
    let small = if blur {
        // Do tamanho pedido (aumenta a pequena, com filtro suave) e desfocada.
        let hh2 = ((hh as u64 * width as u64) / w.max(1) as u64).max(1) as u32;
        let sized = img.resize_exact(width, hh2, image::imageops::FilterType::Triangle);
        image::DynamicImage::ImageRgba8(image::imageops::blur(
            &sized.to_rgba8(),
            width as f32 / 320.0,
        ))
    } else if w > width {
        img.thumbnail(width, u32::MAX)
    } else {
        img
    };
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // JPEG não tem transparência: achata sobre o fundo escuro do app.
    let rgba = small.to_rgba8();
    let mut rgb = image::RgbImage::new(rgba.width(), rgba.height());
    for (x, y, p) in rgba.enumerate_pixels() {
        let a = p[3] as u32;
        let mix = |c: u8, bg: u32| ((c as u32 * a + bg * (255 - a)) / 255) as u8;
        rgb.put_pixel(
            x,
            y,
            image::Rgb([mix(p[0], 18), mix(p[1], 27), mix(p[2], 38)]),
        );
    }
    // Um nome por pedido: a grade e o preparo por trás podem pedir a mesma miniatura juntos.
    static TMP: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = TMP.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = dir.join(format!("{key}-{n}.tmp"));
    let mut file = std::io::BufWriter::new(std::fs::File::create(&tmp).map_err(|e| e.to_string())?);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut file, 85)
        .encode_image(&rgb)
        .map_err(|e| e.to_string())?;
    drop(file);
    std::fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
    let _ = std::fs::write(&size_file, format!("{w}x{hh}"));
    Ok(Thumb {
        path: out.to_string_lossy().into_owned(),
        width: w,
        height: hh,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gera_e_reaproveita_miniatura() {
        let tmp = std::env::temp_dir().join(format!("iserlohn-thumb-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let src = tmp.join("capa.png");
        image::RgbaImage::from_pixel(600, 840, image::Rgba([200, 30, 30, 255]))
            .save(&src)
            .unwrap();
        let cache = tmp.join("thumbs");
        let a = make_thumb(src.to_str().unwrap(), 240, false, &cache).unwrap();
        assert_eq!((a.width, a.height), (600, 840));
        let img = image::open(&a.path).unwrap();
        assert_eq!((img.width(), img.height()), (240, 336));
        let b = make_thumb(src.to_str().unwrap(), 240, false, &cache).unwrap();
        assert_eq!(a.path, b.path);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
