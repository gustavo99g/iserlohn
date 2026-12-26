//! Sync de saves com o servidor (0.5). A regra de quem ganha fica em `iserlohn_core::sync`:
//! cada aparelho lembra o hash base (o último save que ele sincronizou de cada jogo), em
//! `sync-state.json` na pasta de dados do app.
//!
//! - Antes de abrir o jogo (`sync_before`): baixa o save do servidor se só ele mudou, envia o
//!   local se só ele mudou e, se os dois mudaram, devolve o conflito para a tela 8.
//! - Depois do jogo (`sync_after`): envia o save e os states que mudaram na sessão.
//! - Antes de sobrescrever um arquivo do aparelho, uma cópia vai para `sync-backup/`.
//!
//! Sem rede ou com o servidor fora do ar, nada falha: o resultado diz `offline` e o jogo abre
//! com o save do aparelho.

use crate::commands::{
    authed, default_save_dirs, default_state_dirs, duckstation_card_dirs, game_saves,
    pcsx2_card_dirs, ppsspp_dirs, sibling_dirs,
};
use iserlohn_core::models::{SaveVersion, game_id as make_game_id, slug, unique_slug};
use iserlohn_core::hash::sha1_bytes;
use iserlohn_core::pack;
use iserlohn_core::saves::FoundSave;
use iserlohn_core::sync::{SyncAction, decide};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;

type CmdResult<T> = Result<T, String>;

/// Até quantos states de cada jogo vão para o servidor por sessão (os mais novos).
const MAX_STATES: usize = 2;
/// Cópias de segurança guardadas por jogo antes de sobrescrever um save.
const MAX_BACKUPS: usize = 5;

/// Servidor configurado nas Configurações.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ServerCfg {
    pub server: String,
    pub token: String,
    pub device: String,
}

/// O jogo, do jeito que a biblioteca conhece.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GameRef {
    pub rom_path: String,
    pub system: String,
    pub title: String,
    /// Id do manifesto do emulador (`retroarch`, `duckstation`...).
    pub emulator: String,
    #[serde(default)]
    pub names: Vec<String>,
    #[serde(default)]
    pub serials: Vec<String>,
    #[serde(default)]
    pub discs: Vec<String>,
    /// Tempo total no jogo neste aparelho, para a tela de conflito comparar.
    #[serde(default)]
    pub play_ms: Option<i64>,
    /// Sincroniza os save states também (Configurações, "Guardar save states no servidor").
    #[serde(default = "yes")]
    pub states: bool,
}

fn yes() -> bool {
    true
}

/// O save local de um lado do conflito.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LocalSide {
    pub path: String,
    pub modified_ms: u64,
    pub size: u64,
    pub hash: String,
}

/// Resultado de uma rodada de sync, para as telas 4, 5 e 8.
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    /// O servidor não respondeu: nada foi feito.
    pub offline: bool,
    /// O que aconteceu com o save: `up_to_date`, `download`, `upload`, `conflict`, `none`
    /// (o jogo não tem save em nenhum lado) ou `unsupported` (emulador sem save sincronizável).
    pub save: String,
    /// O save do servidor, quando há um.
    pub remote: Option<SaveVersion>,
    /// O save do aparelho, quando há um.
    pub local: Option<LocalSide>,
    /// States enviados ou baixados (nome do arquivo).
    pub states_up: Vec<String>,
    pub states_down: Vec<String>,
    /// Avisos para mostrar (pasta não achada, erro num state...).
    pub notes: Vec<String>,
}

// ---------------------------------------------------------------- estado local (hash base)

#[derive(Serialize, Deserialize, Default)]
struct SyncState {
    /// Hash base por chave de save (`snes-chrono-trigger-usa`, `ps2-cartao-mcd001-ps2`).
    bases: HashMap<String, String>,
}

static STATE_LOCK: Mutex<()> = Mutex::new(());

fn data_dir(app: &tauri::AppHandle) -> CmdResult<PathBuf> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

/// As funções abaixo recebem a pasta de dados do app (`app`), para os testes rodarem sem o Tauri.
fn dir_of(app: &Path) -> CmdResult<PathBuf> {
    Ok(app.to_path_buf())
}

fn load_state(app: &Path) -> SyncState {
    dir_of(app)
        .ok()
        .and_then(|d| std::fs::read(d.join("sync-state.json")).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn set_base(app: &Path, key: &str, hash: &str) -> CmdResult<()> {
    let _guard = STATE_LOCK.lock().map_err(|e| e.to_string())?;
    let mut st = load_state(app);
    st.bases.insert(key.to_string(), hash.to_string());
    let dir = dir_of(app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let tmp = dir.join("sync-state.json.tmp");
    std::fs::write(&tmp, serde_json::to_vec(&st).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, dir.join("sync-state.json")).map_err(|e| e.to_string())
}

fn base_of(app: &Path, key: &str) -> Option<String> {
    load_state(app).bases.get(key).cloned()
}

/// Copia o arquivo para `sync-backup/<chave>/` antes de ele ser sobrescrito. Ficam as últimas 5.
fn backup_local(app: &Path, key: &str, path: &Path) -> CmdResult<()> {
    if !path.is_file() {
        return Ok(());
    }
    let bytes = std::fs::read(path).map_err(|e| format!("não fiz a cópia de segurança: {e}"))?;
    backup_bytes(app, key, &file_name_of(path), &bytes)
}

fn backup_bytes(app: &Path, key: &str, name: &str, bytes: &[u8]) -> CmdResult<()> {
    let dir = dir_of(app)?.join("sync-backup").join(key);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    std::fs::write(dir.join(format!("{stamp}-{name}")), bytes).map_err(|e| format!("não fiz a cópia de segurança: {e}"))?;
    let mut all: Vec<_> = std::fs::read_dir(&dir)
        .map(|rd| rd.flatten().map(|e| e.path()).collect())
        .unwrap_or_default();
    all.sort();
    while all.len() > MAX_BACKUPS {
        let _ = std::fs::remove_file(all.remove(0));
    }
    Ok(())
}

// ---------------------------------------------------------------- o que sincronizar

/// Um save que o sync acompanha: a chave no servidor e o arquivo no aparelho (se existe).
struct Tracked {
    key: String,
    local: Option<FoundSave>,
    /// Onde gravar quando o aparelho ainda não tem o arquivo.
    target_dir: Option<PathBuf>,
    /// Nome do jogo para o servidor (o do jogo, ou "Cartão de memória" nos compartilhados).
    title: String,
    /// Saves que são pastas (PPSSPP): vão juntas num pacote (`iserlohn_core::pack`).
    pack: Option<PackInfo>,
}

/// As pastas de save do jogo e a pasta `SAVEDATA` onde elas ficam.
struct PackInfo {
    savedata: PathBuf,
    dirs: Vec<PathBuf>,
}

impl Tracked {
    /// O que sobe para o servidor: o arquivo, ou o pacote das pastas.
    fn body(&self) -> Result<(String, Vec<u8>), NetErr> {
        let local = self.local.as_ref().ok_or_else(|| NetErr::Other("sem save no aparelho".into()))?;
        let bytes = match &self.pack {
            Some(p) => pack::pack_dirs(&p.dirs),
            None => std::fs::read(&local.path),
        }
        .map_err(|e| NetErr::Other(format!("não li {}: {e}", local.path.display())))?;
        Ok((file_name_of(&local.path), bytes))
    }

    /// Grava no aparelho o que veio do servidor (com cópia de segurança antes).
    fn write(&self, app: &Path, dest: &Path, bytes: &[u8]) -> CmdResult<()> {
        let Some(p) = &self.pack else {
            return write_local(app, &self.key, dest, bytes);
        };
        if !p.dirs.is_empty() {
            let cur = pack::pack_dirs(&p.dirs).map_err(|e| format!("não fiz a cópia de segurança: {e}"))?;
            backup_bytes(app, &self.key, &file_name_of(dest), &cur)?;
        }
        pack::unpack_exact(bytes, &p.savedata, &p.dirs).map(|_| ())
    }
}

fn first_existing(dirs: Vec<PathBuf>) -> Option<PathBuf> {
    dirs.into_iter().find(|d| d.is_dir())
}

fn file_name_of(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Pasta onde o RetroArch guarda os saves fora da pasta da ROM (a última das padrão).
fn retroarch_dir(dirs: Vec<PathBuf>) -> Option<PathBuf> {
    dirs.into_iter().next_back()
}

/// Os saves que este jogo sincroniza, conforme o emulador. Os emuladores sem pasta legível não entram.
async fn tracked_saves(game: &GameRef) -> (Vec<Tracked>, Vec<FoundSave>, HashMap<String, String>) {
    let found = game_saves(
        game.rom_path.clone(),
        Some(game.emulator.clone()),
        Some(game.names.clone()),
        Some(game.serials.clone()),
        None,
        Some(game.discs.clone()),
    )
    .await;
    let rom = PathBuf::from(&game.rom_path);
    let stem = rom.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let id = make_game_id(&game.system, &stem);
    let mut tracked = Vec::new();
    match game.emulator.as_str() {
        "retroarch" => tracked.push(Tracked {
            key: id,
            local: found.saves.first().cloned(),
            target_dir: retroarch_dir(default_save_dirs(&rom)),
            title: game.title.clone(),
            pack: None,
        }),
        "duckstation" => {
            // O cartão do próprio jogo; o compartilhado vira uma chave só dele.
            let own = found.saves.iter().find(|s| !file_name_of(&s.path).starts_with("shared_card"));
            let shared = found.saves.iter().find(|s| file_name_of(&s.path).starts_with("shared_card"));
            match (own, shared) {
                (None, Some(s)) => tracked.push(Tracked {
                    key: format!("psx-cartao-{}", unique_slug(&file_name_of(&s.path))),
                    local: Some(s.clone()),
                    target_dir: None,
                    title: "Cartão de memória compartilhado (DuckStation)".into(),
                    pack: None,
                }),
                (own, _) => tracked.push(Tracked {
                    key: id,
                    local: own.cloned(),
                    target_dir: first_existing(duckstation_card_dirs()),
                    title: game.title.clone(),
                    pack: None,
                }),
            }
        }
        "armsx2" | "nethersx2" => {
            // Os cartões do PS2 são de todos os jogos: cada um é uma chave própria.
            for s in &found.saves {
                tracked.push(Tracked {
                    key: format!("ps2-cartao-{}", unique_slug(&file_name_of(&s.path))),
                    local: Some(s.clone()),
                    target_dir: None,
                    title: format!("Cartão de memória {} (PS2)", file_name_of(&s.path)),
                    pack: None,
                });
            }
        }
        "ppsspp" => {
            // Cada save do PSP é uma pasta em SAVEDATA: as do jogo vão juntas num pacote só.
            let dirs: Vec<PathBuf> = found.saves.iter().map(|s| s.path.clone()).collect();
            let savedata = dirs
                .first()
                .and_then(|d| d.parent().map(Path::to_path_buf))
                .or_else(|| first_existing(ppsspp_dirs()).map(|d| d.join("SAVEDATA")));
            if let Some(savedata) = savedata {
                let local = if dirs.is_empty() {
                    None
                } else {
                    pack::pack_dirs(&dirs).ok().map(|bytes| FoundSave {
                        path: savedata.join(format!("{}.pspsave", slug(&stem))),
                        size: bytes.len() as u64,
                        modified_ms: found.saves.iter().map(|s| s.modified_ms).max().unwrap_or(0),
                        sha1: sha1_bytes(&bytes),
                    })
                };
                tracked.push(Tracked {
                    key: id,
                    local,
                    target_dir: Some(savedata.clone()),
                    title: game.title.clone(),
                    pack: Some(PackInfo { savedata, dirs }),
                });
            }
        }
        _ => {}
    }
    (tracked, found.states, found.labels)
}

/// Slot de um state no servidor: o que vem depois do nome do jogo no RetroArch (`state1`,
/// `state-auto`), ou o nome do arquivo nos que usam o código do disco (`slus-01234-1-sav`).
fn state_slot(game: &GameRef, path: &Path) -> String {
    let name = file_name_of(path);
    let stem = Path::new(&game.rom_path)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    // RetroArch: o que vem depois do nome do jogo. Os outros já têm o código do disco no nome.
    let raw = if game.emulator == "retroarch" {
        name.strip_prefix(&stem).unwrap_or(&name).to_string()
    } else {
        name.clone()
    };
    let mut s = slug(&raw);
    s.truncate(40);
    if s.is_empty() { "0".into() } else { s }
}

/// Pasta onde gravar um state baixado que o aparelho ainda não tem.
fn state_target_dir(game: &GameRef) -> Option<PathBuf> {
    let rom = PathBuf::from(&game.rom_path);
    match game.emulator.as_str() {
        "retroarch" => retroarch_dir(default_state_dirs(&rom)),
        "duckstation" => first_existing(sibling_dirs(&duckstation_card_dirs(), "savestates")),
        "armsx2" | "nethersx2" => first_existing(sibling_dirs(&pcsx2_card_dirs(), "sstates")),
        "ppsspp" => first_existing(ppsspp_dirs().into_iter().map(|d| d.join("PPSSPP_STATE")).collect()),
        _ => None,
    }
}

// ---------------------------------------------------------------- HTTP

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(60))
        .build()
        .unwrap_or_default()
}

fn base_url(cfg: &ServerCfg) -> String {
    cfg.server.trim_end_matches('/').to_string()
}

/// Erro de rede (sem resposta) vira `Offline`; resposta com erro vira texto.
enum NetErr {
    Offline,
    Other(String),
}

impl From<reqwest::Error> for NetErr {
    fn from(e: reqwest::Error) -> Self {
        if e.is_connect() || e.is_timeout() || e.is_request() {
            NetErr::Offline
        } else {
            NetErr::Other(e.to_string())
        }
    }
}

async fn check(resp: reqwest::Response) -> Result<reqwest::Response, NetErr> {
    match resp.status().as_u16() {
        200..=299 => Ok(resp),
        401 => Err(NetErr::Other("token errado ou faltando".into())),
        code => Err(NetErr::Other(format!(
            "servidor respondeu {code}: {}",
            resp.text().await.unwrap_or_default()
        ))),
    }
}

async fn remote_latest(cfg: &ServerCfg, key: &str, kind: &str, slot: &str) -> Result<Option<SaveVersion>, NetErr> {
    let url = format!("{}/games/{key}/saves/latest", base_url(cfg));
    let resp = authed(client().get(&url), &cfg.token)
        .query(&[("kind", kind), ("slot", slot)])
        .send()
        .await?;
    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    Ok(Some(check(resp).await?.json().await?))
}

async fn remote_list(cfg: &ServerCfg, key: &str, kind: Option<&str>) -> Result<Vec<SaveVersion>, NetErr> {
    let url = format!("{}/games/{key}/saves", base_url(cfg));
    let mut req = authed(client().get(&url), &cfg.token);
    if let Some(k) = kind {
        req = req.query(&[("kind", k)]);
    }
    Ok(check(req.send().await?).await?.json().await?)
}

async fn download(cfg: &ServerCfg, key: &str, hash: &str) -> Result<Vec<u8>, NetErr> {
    let url = format!("{}/games/{key}/saves/{hash}/file", base_url(cfg));
    let resp = authed(client().get(&url), &cfg.token).send().await?;
    Ok(check(resp).await?.bytes().await?.to_vec())
}

/// Resultado do envio: aceito, ou conflito com o save atual do servidor.
enum Sent {
    Ok(SaveVersion),
    Conflict(SaveVersion),
}

#[allow(clippy::too_many_arguments)]
async fn upload(
    cfg: &ServerCfg,
    game: &GameRef,
    key: &str,
    title: &str,
    kind: &str,
    slot: &str,
    body: (String, Vec<u8>),
    base: Option<&str>,
    reason: &str,
) -> Result<Sent, NetErr> {
    let (file_name, bytes) = body;
    let url = format!("{}/games/{key}/saves", base_url(cfg));
    let mut q: Vec<(&str, String)> = vec![
        ("device", cfg.device.clone()),
        ("emulator", game.emulator.clone()),
        ("kind", kind.into()),
        ("slot", slot.into()),
        ("file_name", file_name),
        ("title", title.into()),
        ("system", game.system.clone()),
        ("reason", reason.into()),
    ];
    if let Some(b) = base {
        q.push(("base_hash", b.into()));
    }
    if let Some(ms) = game.play_ms {
        q.push(("play_ms", ms.to_string()));
    }
    let resp = authed(client().post(&url), &cfg.token).query(&q).body(bytes).send().await?;
    if resp.status().as_u16() == 409 {
        return Ok(Sent::Conflict(resp.json().await?));
    }
    Ok(Sent::Ok(check(resp).await?.json().await?))
}

fn read_file(path: &Path) -> Result<(String, Vec<u8>), NetErr> {
    let bytes = std::fs::read(path).map_err(|e| NetErr::Other(format!("não li {}: {e}", path.display())))?;
    Ok((file_name_of(path), bytes))
}

/// Grava os bytes do servidor no lugar do save local (com cópia de segurança antes).
fn write_local(app: &Path, key: &str, dest: &Path, bytes: &[u8]) -> CmdResult<()> {
    backup_local(app, key, dest)?;
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = dest.with_extension("iserlohn-tmp");
    std::fs::write(&tmp, bytes).map_err(|e| format!("não gravei {}: {e}", dest.display()))?;
    std::fs::rename(&tmp, dest).map_err(|e| format!("não gravei {}: {e}", dest.display()))
}

fn local_side(f: &FoundSave) -> LocalSide {
    LocalSide {
        path: f.path.to_string_lossy().into_owned(),
        modified_ms: f.modified_ms,
        size: f.size,
        hash: f.sha1.clone(),
    }
}

/// Destino do save baixado: o arquivo local, ou `target_dir` + o nome que veio do servidor.
fn dest_for(t: &Tracked, remote: &SaveVersion) -> Option<PathBuf> {
    if let Some(l) = &t.local {
        return Some(l.path.clone());
    }
    let name = Path::new(&remote.file_name).file_name()?.to_owned();
    t.target_dir.as_ref().map(|d| d.join(name))
}

// ---------------------------------------------------------------- comandos

/// Sincroniza um save só (`t`): devolve a ação feita e preenche o relatório.
async fn sync_one(
    app: &Path,
    cfg: &ServerCfg,
    game: &GameRef,
    t: &Tracked,
    allow_download: bool,
    report: &mut SyncReport,
) -> Result<(), NetErr> {
    let remote = remote_latest(cfg, &t.key, "save", "").await?;
    let base = base_of(app, &t.key);
    let local_hash = t.local.as_ref().map(|l| l.sha1.clone());
    report.local = t.local.as_ref().map(local_side);
    report.remote = remote.clone();
    let action = decide(local_hash.as_deref(), base.as_deref(), remote.as_ref().map(|r| r.hash.as_str()));
    match action {
        SyncAction::UpToDate => {
            report.save = if local_hash.is_some() { "up_to_date".into() } else { "none".into() };
            if let Some(h) = local_hash {
                set_base(app, &t.key, &h).map_err(NetErr::Other)?;
            }
        }
        SyncAction::Download if allow_download => {
            let remote = remote.expect("download só com save no servidor");
            let Some(dest) = dest_for(t, &remote) else {
                report.notes.push("Não achei a pasta de saves do emulador para gravar o save do servidor".into());
                report.save = "none".into();
                return Ok(());
            };
            let bytes = download(cfg, &t.key, &remote.hash).await?;
            t.write(app, &dest, &bytes).map_err(NetErr::Other)?;
            set_base(app, &t.key, &remote.hash).map_err(NetErr::Other)?;
            report.save = "download".into();
        }
        SyncAction::Download => {
            // Depois do jogo, o servidor ter algo mais novo que o aparelho não mexeu é estranho
            // (outro aparelho jogou ao mesmo tempo): fica para o próximo "antes de jogar".
            report.save = "conflict".into();
        }
        SyncAction::Upload => {
            match upload(cfg, game, &t.key, &t.title, "save", "", t.body()?, remote.as_ref().map(|r| r.hash.as_str()), if allow_download { "offline" } else { "session" }).await? {
                Sent::Ok(v) => {
                    set_base(app, &t.key, &v.hash).map_err(NetErr::Other)?;
                    report.remote = Some(v);
                    report.save = "upload".into();
                }
                Sent::Conflict(cur) => {
                    report.remote = Some(cur);
                    report.save = "conflict".into();
                }
            }
        }
        SyncAction::Conflict => report.save = "conflict".into(),
    }
    Ok(())
}

/// Sincroniza todos os saves do jogo. Com mais de um (os cartões do PS2), o relatório fica com o
/// que mais importa: um conflito não some porque o cartão seguinte subiu bem.
async fn sync_all(
    app: &Path,
    cfg: &ServerCfg,
    game: &GameRef,
    tracked: &[Tracked],
    allow_download: bool,
    report: &mut SyncReport,
) -> Result<(), NetErr> {
    let weight = |save: &str| match save {
        "conflict" => 4,
        "download" => 3,
        "upload" => 2,
        "up_to_date" => 1,
        _ => 0,
    };
    for (i, t) in tracked.iter().enumerate() {
        let mut one = SyncReport::default();
        let res = sync_one(app, cfg, game, t, allow_download, &mut one).await;
        report.notes.append(&mut one.notes);
        if i == 0 || weight(&one.save) > weight(&report.save) {
            report.save = one.save;
            report.remote = one.remote;
            report.local = one.local;
        }
        res?;
    }
    Ok(())
}

fn finish(res: Result<(), NetErr>, mut report: SyncReport) -> CmdResult<SyncReport> {
    match res {
        Ok(()) => Ok(report),
        Err(NetErr::Offline) => {
            report.offline = true;
            Ok(report)
        }
        Err(NetErr::Other(e)) => Err(e),
    }
}

/// Antes de abrir o jogo: acerta o save com o servidor e baixa os states mais novos que estão lá.
#[tauri::command]
pub async fn sync_before(app: tauri::AppHandle, cfg: ServerCfg, game: GameRef) -> CmdResult<SyncReport> {
    let dir = data_dir(&app)?;
    sync_before_in(&dir, cfg, game).await
}

pub(crate) async fn sync_before_in(app: &Path, cfg: ServerCfg, game: GameRef) -> CmdResult<SyncReport> {
    let mut report = SyncReport::default();
    let (tracked, states, _) = tracked_saves(&game).await;
    let res = async {
        if tracked.is_empty() {
            report.save = "unsupported".into();
        }
        sync_all(app, &cfg, &game, &tracked, true, &mut report).await?;
        if report.save == "conflict" {
            return Ok(()); // a tela 8 decide; os states esperam
        }
        if let Some(t) = tracked.first().filter(|_| game.states) {
            pull_states(app, &cfg, &game, &t.key, &states, &mut report).await?;
        }
        Ok(())
    }
    .await;
    finish(res, report)
}

/// States do servidor mais novos que os do aparelho (ou que o aparelho não tem) são baixados.
async fn pull_states(
    app: &Path,
    cfg: &ServerCfg,
    game: &GameRef,
    key: &str,
    local: &[FoundSave],
    report: &mut SyncReport,
) -> Result<(), NetErr> {
    let remote = remote_list(cfg, key, Some("state")).await?;
    let target = state_target_dir(game);
    for r in remote {
        let here = local.iter().find(|l| state_slot(game, &l.path) == r.slot);
        if let Some(l) = here {
            let remote_ms = r.created_at.timestamp_millis().max(0) as u64;
            if l.sha1 == r.hash || l.modified_ms >= remote_ms {
                continue;
            }
        }
        let dest = match (here, &target) {
            (Some(l), _) => l.path.clone(),
            (None, Some(dir)) => match Path::new(&r.file_name).file_name() {
                Some(n) => dir.join(n),
                None => continue,
            },
            (None, None) => continue,
        };
        let bytes = download(cfg, key, &r.hash).await?;
        match write_local(app, key, &dest, &bytes) {
            Ok(()) => report.states_down.push(file_name_of(&dest)),
            Err(e) => report.notes.push(e),
        }
    }
    Ok(())
}

/// Depois do jogo: envia o save (se mudou) e até 2 states que mudaram desde `since_ms`.
#[tauri::command]
pub async fn sync_after(app: tauri::AppHandle, cfg: ServerCfg, game: GameRef, since_ms: u64) -> CmdResult<SyncReport> {
    let dir = data_dir(&app)?;
    sync_after_in(&dir, cfg, game, since_ms).await
}

pub(crate) async fn sync_after_in(app: &Path, cfg: ServerCfg, game: GameRef, since_ms: u64) -> CmdResult<SyncReport> {
    let mut report = SyncReport::default();
    let (tracked, states, _) = tracked_saves(&game).await;
    let res = async {
        if tracked.is_empty() {
            report.save = "unsupported".into();
        }
        sync_all(app, &cfg, &game, &tracked, false, &mut report).await?;
        let Some(key) = tracked.first().map(|t| t.key.clone()) else {
            return Ok(());
        };
        let mut changed: Vec<&FoundSave> = states.iter().filter(|s| game.states && s.modified_ms >= since_ms).collect();
        changed.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
        for s in changed.into_iter().take(MAX_STATES) {
            let slot = state_slot(&game, &s.path);
            match upload(&cfg, &game, &key, &game.title, "state", &slot, read_file(&s.path)?, None, "session").await? {
                Sent::Ok(_) | Sent::Conflict(_) => report.states_up.push(file_name_of(&s.path)),
            }
        }
        Ok(())
    }
    .await;
    finish(res, report)
}

/// Tela 8: `keep` é `local` (envia o do aparelho por cima; o do servidor vai para o histórico)
/// ou `server` (baixa o do servidor; o do aparelho fica em `sync-backup/` e é enviado ao
/// histórico antes, para não se perder).
#[tauri::command]
pub async fn sync_resolve(app: tauri::AppHandle, cfg: ServerCfg, game: GameRef, keep: String) -> CmdResult<SyncReport> {
    let dir = data_dir(&app)?;
    sync_resolve_in(&dir, cfg, game, keep).await
}

pub(crate) async fn sync_resolve_in(app: &Path, cfg: ServerCfg, game: GameRef, keep: String) -> CmdResult<SyncReport> {
    let mut report = SyncReport::default();
    let (tracked, _, _) = tracked_saves(&game).await;
    let res = async {
        for t in &tracked {
            let Some(remote) = remote_latest(&cfg, &t.key, "save", "").await? else {
                continue;
            };
            let Some(local) = &t.local else { continue };
            // Só o save que está em conflito: a escolha é sobre ele, não sobre os outros cartões.
            let base = base_of(app, &t.key);
            if decide(Some(&local.sha1), base.as_deref(), Some(&remote.hash)) != SyncAction::Conflict {
                continue;
            }
            // O que for descartado entra no histórico: o local sobe, e o do servidor já está lá.
            match upload(&cfg, &game, &t.key, &t.title, "save", "", t.body()?, Some(&remote.hash), if keep == "local" { "session" } else { "conflict" }).await? {
                Sent::Ok(v) => {
                    if keep == "local" {
                        set_base(app, &t.key, &v.hash).map_err(NetErr::Other)?;
                        report.save = "upload".into();
                        report.remote = Some(v);
                        return Ok(()); // outro conflito, se houver, a tela mostra na próxima conferida
                    }
                    // Escolheu o do servidor: volta a versão anterior como a mais nova.
                    let url = format!("{}/games/{}/saves/{}/restore", base_url(&cfg), t.key, remote.hash);
                    let resp = authed(client().post(&url), &cfg.token)
                        .query(&[("device", cfg.device.as_str())])
                        .send()
                        .await?;
                    let restored: SaveVersion = check(resp).await?.json().await?;
                    let bytes = download(&cfg, &t.key, &restored.hash).await?;
                    t.write(app, &local.path, &bytes).map_err(NetErr::Other)?;
                    set_base(app, &t.key, &restored.hash).map_err(NetErr::Other)?;
                    report.save = "download".into();
                    report.remote = Some(restored);
                    return Ok(());
                }
                Sent::Conflict(cur) => {
                    // Mudou de novo no meio do caminho: a tela pergunta outra vez.
                    report.save = "conflict".into();
                    report.remote = Some(cur);
                    report.local = Some(local_side(local));
                    return Ok(());
                }
            }
        }
        Ok(())
    }
    .await;
    finish(res, report)
}

/// Histórico do save do jogo (tela 13), do mais novo para o mais antigo, e o hash base daqui.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct History {
    pub offline: bool,
    pub key: Option<String>,
    pub versions: Vec<SaveVersion>,
    pub states: Vec<SaveVersion>,
    pub base: Option<String>,
    pub local: Option<LocalSide>,
}

#[tauri::command]
pub async fn save_history(app: tauri::AppHandle, cfg: ServerCfg, game: GameRef) -> CmdResult<History> {
    let dir = data_dir(&app)?;
    save_history_in(&dir, cfg, game).await
}

pub(crate) async fn save_history_in(app: &Path, cfg: ServerCfg, game: GameRef) -> CmdResult<History> {
    let (tracked, _, _) = tracked_saves(&game).await;
    let Some(t) = tracked.first() else {
        return Ok(History { offline: false, key: None, versions: vec![], states: vec![], base: None, local: None });
    };
    let base = base_of(app, &t.key);
    let local = t.local.as_ref().map(local_side);
    let res = async {
        let versions = remote_list(&cfg, &t.key, Some("save")).await?;
        let states = remote_list(&cfg, &t.key, Some("state")).await?;
        Ok::<_, NetErr>((versions, states))
    }
    .await;
    match res {
        Ok((versions, states)) => Ok(History { offline: false, key: Some(t.key.clone()), versions, states, base, local }),
        Err(NetErr::Offline) => Ok(History { offline: true, key: Some(t.key.clone()), versions: vec![], states: vec![], base, local }),
        Err(NetErr::Other(e)) => Err(e),
    }
}

/// Tela 13: volta uma versão antiga. O save atual do aparelho sobe antes (se for novo), para
/// também ficar no histórico, e a versão escolhida é gravada no aparelho.
#[tauri::command]
pub async fn restore_version(app: tauri::AppHandle, cfg: ServerCfg, game: GameRef, hash: String) -> CmdResult<SyncReport> {
    let dir = data_dir(&app)?;
    restore_version_in(&dir, cfg, game, hash).await
}

pub(crate) async fn restore_version_in(app: &Path, cfg: ServerCfg, game: GameRef, hash: String) -> CmdResult<SyncReport> {
    let mut report = SyncReport::default();
    let (tracked, _, _) = tracked_saves(&game).await;
    let res = async {
        let Some(t) = tracked.first() else { return Ok(()) };
        let remote = remote_latest(&cfg, &t.key, "save", "").await?;
        if let (Some(local), Some(r)) = (&t.local, &remote)
            && local.sha1 != r.hash
            && local.sha1 != hash
        {
            // Se outro aparelho enviou no meio do caminho, para: o save daqui ainda não está no histórico.
            if let Sent::Conflict(_) = upload(&cfg, &game, &t.key, &t.title, "save", "", t.body()?, Some(&r.hash), "session").await? {
                return Err(NetErr::Other("outro aparelho acabou de enviar um save; tente de novo".into()));
            }
        }
        let url = format!("{}/games/{}/saves/{hash}/restore", base_url(&cfg), t.key);
        let resp = authed(client().post(&url), &cfg.token)
            .query(&[("device", cfg.device.as_str())])
            .send()
            .await?;
        let restored: SaveVersion = check(resp).await?.json().await?;
        let Some(dest) = dest_for(t, &restored) else {
            report.notes.push("Não achei a pasta de saves do emulador".into());
            return Ok(());
        };
        let bytes = download(&cfg, &t.key, &restored.hash).await?;
        t.write(app, &dest, &bytes).map_err(NetErr::Other)?;
        set_base(app, &t.key, &restored.hash).map_err(NetErr::Other)?;
        report.save = "download".into();
        report.remote = Some(restored);
        Ok(())
    }
    .await;
    finish(res, report)
}

/// O mais novo de cada jogo no servidor (GET /saves), para a biblioteca mostrar o estado do sync.
#[tauri::command]
pub async fn sync_overview(cfg: ServerCfg) -> CmdResult<Option<Vec<SaveVersion>>> {
    let url = format!("{}/saves", base_url(&cfg));
    let res = async { Ok::<_, NetErr>(check(authed(client().get(&url), &cfg.token).send().await?).await?.json().await?) }.await;
    match res {
        Ok(v) => Ok(Some(v)),
        Err(NetErr::Offline) => Ok(None),
        Err(NetErr::Other(e)) => Err(e),
    }
}

/// Id do jogo no servidor, para o app ligar a biblioteca ao que veio do `sync_overview`.
#[tauri::command]
pub fn game_key(system: String, rom_path: String) -> String {
    let stem = Path::new(&rom_path).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    make_game_id(&system, &stem)
}

/// Teste de ponta a ponta com um servidor de verdade. Roda só com ISERLOHN_TEST_SERVER e
/// ISERLOHN_TEST_TOKEN definidos (por exemplo um `iserlohn-server` local com Postgres):
/// `ISERLOHN_TEST_SERVER=http://127.0.0.1:8099 ISERLOHN_TEST_TOKEN=tok cargo test -p iserlohn-client sync`
#[cfg(test)]
mod tests {
    use super::*;

    fn game(rom: &Path) -> GameRef {
        GameRef {
            rom_path: rom.to_string_lossy().into_owned(),
            system: "snes".into(),
            title: "Jogo de teste".into(),
            emulator: "retroarch".into(),
            names: vec![],
            serials: vec![],
            discs: vec![],
            play_ms: Some(60_000),
            states: true,
        }
    }

    #[test]
    fn dois_aparelhos() {
        let (Ok(server), Ok(token)) = (std::env::var("ISERLOHN_TEST_SERVER"), std::env::var("ISERLOHN_TEST_TOKEN")) else {
            eprintln!("sem ISERLOHN_TEST_SERVER: teste pulado");
            return;
        };
        let tmp = tempfile::tempdir().unwrap();
        // O RetroArch do desktop grava em $HOME/.config/retroarch/saves: aponta o HOME para o teste.
        unsafe { std::env::set_var("HOME", tmp.path().join("home")) };
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let name = format!("Jogo {stamp}");
        let mk = |dev: &str| {
            let dir = tmp.path().join(dev);
            std::fs::create_dir_all(dir.join("roms")).unwrap();
            std::fs::create_dir_all(dir.join("data")).unwrap();
            let rom = dir.join("roms").join(format!("{name}.sfc"));
            std::fs::write(&rom, b"rom").unwrap();
            (dir.join("data"), rom)
        };
        let (data_a, rom_a) = mk("odin");
        let (data_b, rom_b) = mk("pc");
        let cfg = |device: &str| ServerCfg { server: server.clone(), token: token.clone(), device: device.into() };
        let save_a = rom_a.with_extension("srm");
        fn run<F: std::future::Future>(f: F) -> F::Output {
            tauri::async_runtime::block_on(f)
        }

        // 1. O Odin joga e envia.
        std::fs::write(&save_a, b"save 1").unwrap();
        let r = run(sync_after_in(&data_a, cfg("Odin"), game(&rom_a), 0)).unwrap();
        assert_eq!(r.save, "upload");
        let first = r.remote.unwrap().hash;

        // 2. O PC não tem save: baixa antes de abrir, para a pasta do RetroArch.
        let r = run(sync_before_in(&data_b, cfg("PC"), game(&rom_b))).unwrap();
        assert_eq!(r.save, "download");
        let save_b = tmp.path().join("home/.config/retroarch/saves").join(format!("{name}.srm"));
        assert_eq!(std::fs::read(&save_b).unwrap(), b"save 1");

        // 3. Os dois jogam sem sincronizar: o PC envia primeiro, o Odin dá conflito.
        std::fs::write(&save_b, b"save do pc").unwrap();
        assert_eq!(run(sync_after_in(&data_b, cfg("PC"), game(&rom_b), 0)).unwrap().save, "upload");
        std::fs::write(&save_a, b"save do odin").unwrap();
        let r = run(sync_before_in(&data_a, cfg("Odin"), game(&rom_a))).unwrap();
        assert_eq!(r.save, "conflict");
        assert_eq!(r.remote.unwrap().device, "PC");

        // 4. O Odin fica com o do servidor; o dele vai para o histórico.
        let r = run(sync_resolve_in(&data_a, cfg("Odin"), game(&rom_a), "server".into())).unwrap();
        assert_eq!(r.save, "download");
        assert_eq!(std::fs::read(&save_a).unwrap(), b"save do pc");
        let h = run(save_history_in(&data_a, cfg("Odin"), game(&rom_a))).unwrap();
        assert!(h.versions.iter().any(|v| v.reason == "conflict" && v.device == "Odin"));
        assert_eq!(run(sync_before_in(&data_a, cfg("Odin"), game(&rom_a))).unwrap().save, "up_to_date");

        // 5. Restaurar a primeira versão volta o arquivo, e o PC baixa a restaurada.
        let r = run(restore_version_in(&data_a, cfg("Odin"), game(&rom_a), first)).unwrap();
        assert_eq!(r.save, "download");
        assert_eq!(std::fs::read(&save_a).unwrap(), b"save 1");
        assert_eq!(run(sync_before_in(&data_b, cfg("PC"), game(&rom_b))).unwrap().save, "download");
        assert_eq!(std::fs::read(&save_b).unwrap(), b"save 1");

        // Cópias de segurança antes de sobrescrever.
        assert!(data_a.join("sync-backup").read_dir().unwrap().next().is_some());
    }

    /// Cartões do PS2 e pastas do PSP, com a memória interna trocada por uma pasta do teste.
    /// `ISERLOHN_STORAGE` vale para o processo todo, então os dois casos ficam num teste só.
    #[test]
    fn cartoes_e_pastas() {
        let (Ok(server), Ok(token)) = (std::env::var("ISERLOHN_TEST_SERVER"), std::env::var("ISERLOHN_TEST_TOKEN")) else {
            eprintln!("sem ISERLOHN_TEST_SERVER: teste pulado");
            return;
        };
        fn run<F: std::future::Future>(f: F) -> F::Output {
            tauri::async_runtime::block_on(f)
        }
        let tmp = tempfile::tempdir().unwrap();
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let data = tmp.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        unsafe { std::env::set_var("ISERLOHN_STORAGE", tmp.path()) };
        let cfg = ServerCfg { server, token, device: "Odin".into() };

        // Dois cartões ligados: só um em conflito. Escolher o do servidor não mexe no outro.
        let ps2 = tmp.path().join("Android/data/com.armsx2/files");
        std::fs::create_dir_all(ps2.join("memcards")).unwrap();
        std::fs::create_dir_all(ps2.join("inis")).unwrap();
        let (c1, c2) = (format!("a{stamp}.ps2"), format!("b{stamp}.ps2"));
        std::fs::write(ps2.join("inis/PCSX2.ini"), format!("Slot1_Enable = true\nSlot1_Filename = {c1}\nSlot2_Enable = true\nSlot2_Filename = {c2}\n")).unwrap();
        let (p1, p2) = (ps2.join("memcards").join(&c1), ps2.join("memcards").join(&c2));
        let mut g = game(&tmp.path().join(format!("Jogo {stamp}.iso")));
        g.system = "ps2".into();
        g.emulator = "armsx2".into();
        std::fs::write(&p1, b"c1 v1").unwrap();
        std::fs::write(&p2, b"c2 v1").unwrap();
        assert_eq!(run(sync_after_in(&data, cfg.clone(), g.clone(), 0)).unwrap().save, "upload");
        let send = |name: &str, base: &[u8], bytes: &[u8]| {
            let key = format!("ps2-cartao-{}", slug(name));
            let sent = run(upload(&cfg, &g, &key, "", "save", "", (name.into(), bytes.to_vec()), Some(&sha1_bytes(base)), "session"));
            assert!(matches!(sent, Ok(Sent::Ok(_))));
        };
        send(&c1, b"c1 v1", b"c1 do pc");
        // O cartão em conflito é o mexido por último (vem primeiro na lista).
        let pause = || std::thread::sleep(Duration::from_millis(20));
        std::fs::write(&p2, b"c2 v2, so daqui").unwrap();
        pause();
        std::fs::write(&p1, b"c1 do odin").unwrap();
        // Depois do jogo, o conflito de um cartão não some atrás do outro que subiu.
        assert_eq!(run(sync_after_in(&data, cfg.clone(), g.clone(), 0)).unwrap().save, "conflict");
        std::fs::write(&p2, b"c2 v3, so daqui").unwrap();
        pause();
        std::fs::write(&p1, b"c1 do odin, de novo").unwrap();
        let r = run(sync_before_in(&data, cfg.clone(), g.clone())).unwrap();
        assert_eq!(r.save, "conflict");
        run(sync_resolve_in(&data, cfg.clone(), g.clone(), "server".into())).unwrap();
        assert_eq!(std::fs::read(&p1).unwrap(), b"c1 do pc");
        assert_eq!(std::fs::read(&p2).unwrap(), b"c2 v3, so daqui");

        // PSP: baixar a versão com um slot só tira do aparelho o slot que ela não tem.
        let sd = tmp.path().join("PSP/SAVEDATA");
        let title = format!("Jogo {stamp}");
        let put = |folder: &str| {
            std::fs::create_dir_all(sd.join(folder)).unwrap();
            std::fs::write(sd.join(folder).join("PARAM.SFO"), iserlohn_core::saves::tiny_sfo(&title)).unwrap();
        };
        put("ULUS10041DATA00");
        put("ULUS99999DATA00");
        std::fs::write(sd.join("ULUS99999DATA00/PARAM.SFO"), iserlohn_core::saves::tiny_sfo("Outro")).unwrap();
        let mut g = game(&tmp.path().join(format!("{title}.iso")));
        g.system = "psp".into();
        g.emulator = "ppsspp".into();
        g.names = vec![title.clone()];
        let first = run(sync_after_in(&data, cfg.clone(), g.clone(), 0)).unwrap().remote.unwrap().hash;
        put("ULUS10041DATA01");
        std::fs::write(sd.join("ULUS10041DATA00/NOVO.BIN"), b"x").unwrap();
        assert_eq!(run(sync_after_in(&data, cfg.clone(), g.clone(), 0)).unwrap().save, "upload");
        run(restore_version_in(&data, cfg.clone(), g.clone(), first)).unwrap();
        assert!(!sd.join("ULUS10041DATA01").exists());
        assert!(!sd.join("ULUS10041DATA00/NOVO.BIN").exists());
        assert!(sd.join("ULUS99999DATA00/PARAM.SFO").exists(), "outro jogo fica como está");
        assert_eq!(run(sync_before_in(&data, cfg.clone(), g)).unwrap().save, "up_to_date");
    }
}

// ---------------------------------------------------------------- lista de desejos (loja)

/// Um jogo da lista de desejos no servidor.
#[derive(Serialize, Deserialize, Clone)]
pub struct Wish {
    pub id: String,
    pub item: serde_json::Value,
    #[serde(default)]
    pub device: String,
    /// Data em texto ISO, do jeito que o servidor manda.
    #[serde(default)]
    pub added_at: Option<String>,
}

/// A lista do servidor, ou None se ele não respondeu.
#[tauri::command]
pub async fn wishlist_get(cfg: ServerCfg) -> CmdResult<Option<Vec<Wish>>> {
    let url = format!("{}/wishlist", base_url(&cfg));
    let res = async { Ok::<_, NetErr>(check(authed(client().get(&url), &cfg.token).send().await?).await?.json().await?) }.await;
    match res {
        Ok(v) => Ok(Some(v)),
        Err(NetErr::Offline) => Ok(None),
        Err(NetErr::Other(e)) => Err(e),
    }
}

/// Põe (`item` com valor) ou tira (`item` nulo) um jogo da lista. Volta false se o servidor não respondeu.
#[tauri::command]
pub async fn wishlist_set(cfg: ServerCfg, id: String, item: Option<serde_json::Value>) -> CmdResult<bool> {
    let url = format!("{}/wishlist/{id}", base_url(&cfg));
    let res = async {
        let req = match &item {
            Some(it) => client().put(&url).query(&[("device", cfg.device.as_str())]).json(it),
            None => client().delete(&url),
        };
        check(authed(req, &cfg.token).send().await?).await?;
        Ok::<_, NetErr>(())
    }
    .await;
    match res {
        Ok(()) => Ok(true),
        Err(NetErr::Offline) => Ok(false),
        Err(NetErr::Other(e)) => Err(e),
    }
}
