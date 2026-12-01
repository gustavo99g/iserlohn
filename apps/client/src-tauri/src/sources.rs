//! Fontes de arte que pedem chave: RetroAchievements (acha o jogo pelo hash da ROM) e IGDB (da Twitch,
//! busca por nome). As duas devolvem URLs de arte por tipo, no mesmo formato das outras fontes do scraper.

use crate::library::Meta;
use crate::scraper::Candidate;
use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

// ---------------------------------------------------------------- RetroAchievements

const RA_API: &str = "https://retroachievements.org/API";
const RA_MEDIA: &str = "https://media.retroachievements.org";
/// A lista de jogos de cada console fica guardada por uma semana.
const RA_LIST_TTL: Duration = Duration::from_secs(7 * 24 * 3600);

/// Id de cada sistema no RetroAchievements.
pub fn ra_console(id: &str) -> Option<u32> {
    Some(match id {
        "snes" => 3,
        "gb" => 4,
        "gba" => 5,
        "segacd" => 9,
        "psx" => 12,
        "gc" => 16,
        "ps2" => 21,
        "saturn" => 39,
        "dreamcast" => 40,
        "psp" => 41,
        "wonderswancolor" => 53,
        _ => return None,
    })
}

/// Hash no padrão do RetroAchievements, só para os sistemas de cartucho em que ele é o MD5 do arquivo
/// (o SNES tira o cabeçalho de 512 bytes das cópias antigas). Disco e arquivo compactado ficam de fora:
/// para esses o jogo é achado pelo nome.
pub fn ra_hash(system: &str, rom: &Path) -> Option<String> {
    if !matches!(system, "gb" | "gba" | "snes" | "wonderswancolor") {
        return None;
    }
    let ext = rom.extension()?.to_string_lossy().to_lowercase();
    if matches!(ext.as_str(), "zip" | "7z" | "rar") {
        return None;
    }
    let bytes = std::fs::read(rom).ok()?;
    let data = if system == "snes" && bytes.len() % 8192 == 512 {
        &bytes[512..]
    } else {
        &bytes[..]
    };
    Some(format!("{:x}", Md5::digest(data)))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct RaGame {
    #[serde(rename = "ID")]
    pub id: u64,
    pub title: String,
    #[serde(default)]
    pub hashes: Vec<String>,
}

/// Lista de jogos do console, com os hashes (guardada em `<cache>/ra/<console>.json`).
async fn ra_games(
    client: &reqwest::Client,
    key: &str,
    console: u32,
    cache: &Path,
) -> Result<Vec<RaGame>, String> {
    let file = cache.join("ra").join(format!("{console}.json"));
    let fresh = std::fs::metadata(&file)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .is_some_and(|age| age < RA_LIST_TTL);
    if fresh {
        if let Ok(list) = std::fs::read(&file)
            .map_err(|e| e.to_string())
            .and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string()))
        {
            return Ok(list);
        }
    }
    let url = format!(
        "{RA_API}/API_GetGameList.php?y={}&i={console}&h=1&f=1",
        enc(key)
    );
    let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
    if resp.status() == 401 || resp.status() == 403 {
        return Err("RetroAchievements recusou a chave".into());
    }
    if !resp.status().is_success() {
        return Err(format!(
            "RetroAchievements respondeu {}",
            resp.status().as_u16()
        ));
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    let list: Vec<RaGame> =
        serde_json::from_slice(&bytes).map_err(|e| format!("RetroAchievements: {e}"))?;
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
        let _ = std::fs::write(&file, &bytes);
    }
    Ok(list)
}

/// Nome reduzido para comparar: sem o que vem entre parênteses/colchetes, sem "~Hack~" e afins,
/// só letras e números em minúsculas.
pub fn norm(name: &str) -> String {
    let mut out = String::new();
    let mut depth = 0i32;
    for c in name.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            _ if depth > 0 => {}
            c if c.is_alphanumeric() => out.push_str(&fold(c)),
            _ => {}
        }
    }
    out
}

/// Letra em minúsculas e sem acento ("Böse" e "Bose" ficam iguais).
fn fold(c: char) -> String {
    c.to_lowercase()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'å' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'ø' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            'ý' | 'ÿ' => 'y',
            c => c,
        })
        .collect()
}

/// Artes de um jogo do RetroAchievements: capa, tela de título e print.
/// As artes do jogo no RetroAchievements e o nome dele lá (sem as etiquetas `~Hack~`).
async fn ra_medias(
    client: &reqwest::Client,
    key: &str,
    id: &str,
) -> Result<(Option<String>, Vec<(String, String)>), String> {
    let url = format!("{RA_API}/API_GetGame.php?y={}&i={}", enc(key), enc(id));
    let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!(
            "RetroAchievements respondeu {}",
            resp.status().as_u16()
        ));
    }
    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("RetroAchievements: {e}"))?;
    let mut out = Vec::new();
    for (kind, field) in [
        ("cover", "ImageBoxArt"),
        ("titlescreen", "ImageTitle"),
        ("screenshot", "ImageIngame"),
    ] {
        if let Some(p) = json[field]
            .as_str()
            .filter(|p| !p.is_empty() && !p.ends_with("000002.png"))
        {
            out.push((kind.to_string(), format!("{RA_MEDIA}{p}")));
        }
    }
    Ok((
        json["Title"]
            .as_str()
            .map(ra_title)
            .filter(|t| !t.is_empty()),
        out,
    ))
}

/// "~Hack~ Super Mario World: The Lost Levels" -> "Super Mario World: The Lost Levels"
pub fn ra_title(t: &str) -> String {
    let mut t = t.trim();
    while let Some(rest) = t
        .strip_prefix('~')
        .and_then(|r| r.split_once('~'))
        .map(|(_, r)| r.trim())
    {
        t = rest;
    }
    t.to_string()
}

/// Artes do RetroAchievements para a ROM e o nome do jogo lá: pelo resultado escolhido, pelo hash ou pelo nome exato.
pub async fn retroachievements(
    client: &reqwest::Client,
    key: &str,
    system: &str,
    rom: &Path,
    name: &str,
    pick: Option<&str>,
    cache: &Path,
) -> Result<(Option<String>, Vec<(String, String)>), String> {
    if let Some(id) = pick {
        // Escolha da pessoa na busca: as conquistas passam a usar esse jogo também.
        if let Ok(n) = id.parse::<u64>() {
            ra_remember(cache, rom, n);
        }
        return ra_medias(client, key, id).await;
    }
    match ra_find(client, key, system, rom, name, cache).await? {
        Some(g) => ra_medias(client, key, &g.id.to_string()).await,
        None => Ok((None, Vec::new())),
    }
}

/// O jogo da ROM no RetroAchievements: pelo hash (cartuchos) ou pelo nome exato.
pub async fn ra_find(
    client: &reqwest::Client,
    key: &str,
    system: &str,
    rom: &Path,
    name: &str,
    cache: &Path,
) -> Result<Option<RaGame>, String> {
    let Some(console) = ra_console(system) else {
        return Ok(None);
    };
    let games = ra_games(client, key, console, cache).await?;
    Ok(ra_match(&games, ra_hash(system, rom).as_deref(), name).cloned())
}

/// `name` pode trazer mais de um nome, um por linha (o da ROM e o oficial): vale o primeiro que achar.
fn ra_match<'a>(games: &'a [RaGame], hash: Option<&str>, name: &str) -> Option<&'a RaGame> {
    if let Some(g) = hash.and_then(|h| {
        games
            .iter()
            .find(|g| g.hashes.iter().any(|x| x.eq_ignore_ascii_case(h)))
    }) {
        return Some(g);
    }
    name.lines()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .find_map(|n| ra_match_name(games, n))
}

fn ra_match_name<'a>(games: &'a [RaGame], name: &str) -> Option<&'a RaGame> {
    None.or_else(|| {
        let n = norm(name);
        games.iter().find(|g| norm(&g.title) == n)
    })
    .or_else(|| {
        // Nome curto da ROM ("Xenosaga Episode 2") contra o título com subtítulo do
        // RetroAchievements ("Xenosaga Episode II: Jenseits von Gut und Böse"): as palavras do
        // nome têm que ser o começo do título, palavra por palavra (o III não vale pelo II).
        let want = words(name);
        if want.is_empty() {
            return None;
        }
        games
            .iter()
            .filter(|g| !g.title.contains('~'))
            .filter(|g| words(&g.title).starts_with(&want))
            .min_by_key(|g| g.title.len())
    })
}

/// Palavras do nome em minúsculas, sem o que vem entre parênteses e com os números de 1 a 10
/// em algarismos romanos ("Episode 2" e "Episode II" ficam iguais).
fn words(name: &str) -> Vec<String> {
    const ROMAN: [&str; 10] = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];
    let mut clean = String::new();
    let mut depth = 0i32;
    for c in name.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            _ if depth > 0 => {}
            '\'' | '’' => {}
            c if c.is_alphanumeric() => clean.push_str(&fold(c)),
            _ => clean.push(' '),
        }
    }
    clean
        .split_whitespace()
        .map(|w| match w.parse::<usize>() {
            Ok(n @ 1..=10) => ROMAN[n - 1].to_string(),
            _ => w.to_string(),
        })
        .collect()
}

/// Uma conquista do jogo, com a data em que a pessoa ganhou (se ganhou).
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Cheevo {
    pub id: u64,
    pub title: String,
    pub description: String,
    pub points: u32,
    /// URL do emblema (a versão cinza quando ainda está bloqueada).
    pub badge: String,
    /// "2026-10-14 21:10:00" (UTC), como o RetroAchievements manda.
    pub earned_at: Option<String>,
    pub hardcore: bool,
    pub order: i64,
}

/// Conquistas e progresso da pessoa num jogo.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Cheevos {
    pub game_id: u64,
    pub title: String,
    /// Usuário do progresso; vazio quando não há usuário nas Configurações.
    pub user: String,
    pub total: u32,
    pub earned: u32,
    pub earned_hardcore: u32,
    pub points: u32,
    pub points_earned: u32,
    pub list: Vec<Cheevo>,
    /// Veio da última leitura guardada (sem rede ou o RetroAchievements fora do ar).
    #[serde(default)]
    pub offline: bool,
}

/// Lê a resposta do `API_GetGameInfoAndUserProgress` (ou do `API_GetGameExtended`, sem usuário).
pub fn ra_cheevos(json: &serde_json::Value, user: &str) -> Cheevos {
    let mut list: Vec<Cheevo> = match &json["Achievements"] {
        serde_json::Value::Object(m) => m.values().filter_map(cheevo).collect(),
        serde_json::Value::Array(a) => a.iter().filter_map(cheevo).collect(),
        _ => Vec::new(),
    };
    list.sort_by_key(|c| (c.order, c.id));
    let got = |c: &&Cheevo| c.earned_at.is_some();
    Cheevos {
        game_id: json["ID"].as_u64().unwrap_or(0),
        title: json["Title"].as_str().unwrap_or("").to_string(),
        user: user.to_string(),
        total: list.len() as u32,
        earned: list.iter().filter(got).count() as u32,
        earned_hardcore: list.iter().filter(|c| c.hardcore).count() as u32,
        points: list.iter().map(|c| c.points).sum(),
        points_earned: list.iter().filter(got).map(|c| c.points).sum(),
        list,
        offline: false,
    }
}

fn num(v: &serde_json::Value) -> Option<i64> {
    v.as_i64()
        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
}

fn cheevo(a: &serde_json::Value) -> Option<Cheevo> {
    let id = num(&a["ID"])? as u64;
    let date = |f: &str| a[f].as_str().filter(|s| !s.is_empty()).map(str::to_string);
    let hard = date("DateEarnedHardcore");
    let earned_at = hard.clone().or_else(|| date("DateEarned"));
    let badge = a["BadgeName"].as_str().unwrap_or("");
    Some(Cheevo {
        id,
        title: a["Title"].as_str().unwrap_or("").to_string(),
        description: a["Description"].as_str().unwrap_or("").to_string(),
        points: num(&a["Points"]).unwrap_or(0).max(0) as u32,
        badge: if badge.is_empty() {
            String::new()
        } else if earned_at.is_some() {
            format!("{RA_MEDIA}/Badge/{badge}.png")
        } else {
            format!("{RA_MEDIA}/Badge/{badge}_lock.png")
        },
        earned_at,
        hardcore: hard.is_some(),
        order: num(&a["DisplayOrder"]).unwrap_or(0),
    })
}

/// Guarda qual jogo do RetroAchievements é a ROM (`<cache>/ra/ids.json`), achado ou escolhido.
fn ra_remember(cache: &Path, rom: &Path, id: u64) {
    let ids = cache.join("ra").join("ids.json");
    let mut known: std::collections::HashMap<String, u64> = std::fs::read(&ids)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    known.insert(rom.to_string_lossy().to_string(), id);
    if let Some(dir) = ids.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(&ids, serde_json::to_vec(&known).unwrap_or_default());
}

/// Conquistas do jogo da ROM, com o progresso do usuário. `None`: o jogo não está no RetroAchievements.
/// Sem rede, devolve a última leitura guardada em `<cache>/ra/progress/<jogo>.json`.
pub async fn ra_progress(
    client: &reqwest::Client,
    key: &str,
    user: &str,
    system: &str,
    rom: &Path,
    name: &str,
    cache: &Path,
) -> Result<Option<Cheevos>, String> {
    let ids = cache.join("ra").join("ids.json");
    let rom_key = rom.to_string_lossy().to_string();
    let known: std::collections::HashMap<String, u64> = std::fs::read(&ids)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let id = match known.get(&rom_key) {
        Some(id) => *id,
        None => match ra_find(client, key, system, rom, name, cache).await? {
            Some(g) => {
                ra_remember(cache, rom, g.id);
                g.id
            }
            None => return Ok(None),
        },
    };
    let saved = cache
        .join("ra")
        .join("progress")
        .join(format!("{id}-{}.json", norm(user)));
    let offline = || -> Option<Cheevos> {
        let mut c: Cheevos = serde_json::from_slice(&std::fs::read(&saved).ok()?).ok()?;
        c.offline = true;
        Some(c)
    };
    let url = if user.is_empty() {
        format!("{RA_API}/API_GetGameExtended.php?y={}&i={id}", enc(key))
    } else {
        format!(
            "{RA_API}/API_GetGameInfoAndUserProgress.php?y={}&u={}&g={id}",
            enc(key),
            enc(user)
        )
    };
    let fetched = async {
        let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
        if resp.status() == 401 || resp.status() == 403 {
            return Err("RetroAchievements recusou a chave".to_string());
        }
        if !resp.status().is_success() {
            return Err(format!(
                "RetroAchievements respondeu {}",
                resp.status().as_u16()
            ));
        }
        resp.json::<serde_json::Value>()
            .await
            .map_err(|e| format!("RetroAchievements: {e}"))
    }
    .await;
    match fetched {
        Ok(json) => {
            let mut c = ra_cheevos(&json, user);
            if c.game_id == 0 {
                c.game_id = id;
            }
            if let Some(dir) = saved.parent() {
                let _ = std::fs::create_dir_all(dir);
                let _ = std::fs::write(&saved, serde_json::to_vec(&c).unwrap_or_default());
            }
            Ok(Some(c))
        }
        Err(e) => offline().map(Some).ok_or(e),
    }
}

/// Jogos do console cujo nome contém o que foi digitado (até 12), para a lista de resultados.
pub async fn ra_search(
    client: &reqwest::Client,
    key: &str,
    system: &str,
    query: &str,
    cache: &Path,
) -> Result<Vec<Candidate>, String> {
    let Some(console) = ra_console(system) else {
        return Ok(Vec::new());
    };
    let q = norm(query);
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let games = ra_games(client, key, console, cache).await?;
    let mut hits: Vec<&RaGame> = games
        .iter()
        .filter(|g| norm(&g.title).contains(&q))
        .collect();
    // Primeiro o nome igual, depois os mais curtos (o jogo base antes de hacks e coletâneas).
    hits.sort_by_key(|g| (norm(&g.title) != q, g.title.contains('~'), g.title.len()));
    Ok(hits
        .into_iter()
        .take(12)
        .map(|g| Candidate {
            source: "retroachievements".into(),
            id: g.id.to_string(),
            name: g.title.clone(),
            year: None,
            platform: None,
            thumb: None,
            medias: Vec::new(),
            meta: None,
        })
        .collect())
}

// ---------------------------------------------------------------- IGDB

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IgdbLogin {
    pub client_id: String,
    pub client_secret: String,
}

/// Token da Twitch (vale ~60 dias): guardado em memória enquanto o app está aberto.
pub(crate) static IGDB_TOKEN: Mutex<Option<(String, String, SystemTime)>> = Mutex::new(None);

/// Id de cada sistema no IGDB.
pub fn igdb_platform(id: &str) -> Option<u32> {
    Some(match id {
        "wii" => 5,
        "psx" => 7,
        "ps2" => 8,
        "snes" => 19,
        "gc" => 21,
        "dreamcast" => 23,
        "gba" => 24,
        "saturn" => 32,
        "gb" => 33,
        "psp" => 38,
        "segacd" => 78,
        "wonderswancolor" => 123,
        "switch" => 130,
        _ => return None,
    })
}

pub(crate) async fn igdb_token(client: &reqwest::Client, login: &IgdbLogin) -> Result<String, String> {
    if let Some((id, token, until)) = IGDB_TOKEN.lock().unwrap().clone() {
        if id == login.client_id && SystemTime::now() < until {
            return Ok(token);
        }
    }
    let url = format!(
        "https://id.twitch.tv/oauth2/token?client_id={}&client_secret={}&grant_type=client_credentials",
        enc(&login.client_id),
        enc(&login.client_secret)
    );
    let resp = client.post(&url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err("IGDB: a Twitch recusou o Client ID / Client Secret".into());
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| format!("IGDB: {e}"))?;
    let token = json["access_token"]
        .as_str()
        .ok_or("IGDB: a Twitch não mandou o token")?
        .to_string();
    let secs = json["expires_in"]
        .as_u64()
        .unwrap_or(3600)
        .saturating_sub(300);
    *IGDB_TOKEN.lock().unwrap() = Some((
        login.client_id.clone(),
        token.clone(),
        SystemTime::now() + Duration::from_secs(secs),
    ));
    Ok(token)
}

pub(crate) fn igdb_img(size: &str, id: &str) -> String {
    format!("https://images.igdb.com/igdb/image/upload/{size}/{id}.jpg")
}

/// Jogos do IGDB com esse nome, no sistema (até 10), já com as artes de cada um.
pub async fn igdb_search(
    client: &reqwest::Client,
    login: &IgdbLogin,
    system: &str,
    query: &str,
) -> Result<Vec<Candidate>, String> {
    let token = igdb_token(client, login).await?;
    let filter = igdb_platform(system)
        .map(|p| format!(" where platforms = ({p});"))
        .unwrap_or_default();
    let q = query.replace('"', "");
    let body = format!(
        "search \"{q}\"; fields name,summary,first_release_date,genres.name,involved_companies.company.name,involved_companies.developer,involved_companies.publisher,total_rating,platforms.abbreviation,cover.image_id,screenshots.image_id,artworks.image_id;{filter} limit 10;"
    );
    // O IGDB aceita 4 pedidos por segundo: no "Baixar artes que faltam" (um jogo atrás do outro)
    // um 429 de vez em quando é normal, e basta esperar um pouco e pedir de novo.
    let mut tries = 0;
    let resp = loop {
        let resp = client
            .post("https://api.igdb.com/v4/games")
            .header("Client-ID", &login.client_id)
            .bearer_auth(&token)
            .body(body.clone())
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if resp.status() != 429 || tries == 3 {
            break resp;
        }
        tries += 1;
        tokio::time::sleep(Duration::from_millis(400 * tries)).await;
    };
    if resp.status() == 401 || resp.status() == 403 {
        *IGDB_TOKEN.lock().unwrap() = None;
        return Err("IGDB recusou a chave".into());
    }
    if !resp.status().is_success() {
        return Err(format!("IGDB respondeu {}", resp.status().as_u16()));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| format!("IGDB: {e}"))?;
    Ok(igdb_candidates(&json))
}

pub fn igdb_candidates(json: &serde_json::Value) -> Vec<Candidate> {
    json.as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .filter_map(|g| {
            let name = g["name"].as_str()?.to_string();
            let first = |field: &str| g[field][0]["image_id"].as_str().map(str::to_string);
            let cover = g["cover"]["image_id"].as_str().map(str::to_string);
            let mut medias = Vec::new();
            if let Some(c) = &cover {
                medias.push(("cover".to_string(), igdb_img("t_cover_big_2x", c)));
            }
            if let Some(s) = first("screenshots") {
                medias.push(("screenshot".to_string(), igdb_img("t_screenshot_big", &s)));
            }
            if let Some(a) = first("artworks") {
                medias.push(("fanart".to_string(), igdb_img("t_1080p", &a)));
            }
            Some(Candidate {
                source: "igdb".into(),
                id: g["id"].to_string(),
                name,
                year: g["first_release_date"]
                    .as_i64()
                    .map(|t| year_of(t).to_string()),
                platform: g["platforms"]
                    .as_array()
                    .map(|ps| {
                        ps.iter()
                            .filter_map(|p| p["abbreviation"].as_str())
                            .collect::<Vec<_>>()
                            .join(", ")
                    })
                    .filter(|s| !s.is_empty()),
                thumb: cover.map(|c| igdb_img("t_cover_small", &c)),
                medias,
                meta: Some(igdb_meta(g)).filter(|m| *m != Meta::default()),
            })
        })
        .collect()
}

/// Gênero do IGDB em português, no estilo curto dos filtros.
pub(crate) fn igdb_genre(name: &str) -> String {
    match name {
        "Role-playing (RPG)" => "RPG",
        "Platform" => "Plataforma",
        "Adventure" => "Aventura",
        "Shooter" => "Tiro",
        "Fighting" => "Luta",
        "Racing" => "Corrida",
        "Sport" => "Esporte",
        "Puzzle" => "Quebra-cabeça",
        "Strategy" => "Estratégia",
        "Real Time Strategy (RTS)" => "Estratégia em tempo real",
        "Turn-based strategy (TBS)" => "Estratégia por turnos",
        "Tactical" => "Tático",
        "Simulator" => "Simulação",
        "Hack and slash/Beat 'em up" => "Beat 'em up",
        "Music" => "Música",
        "Card & Board Game" => "Cartas e tabuleiro",
        "Quiz/Trivia" => "Quiz",
        "Visual Novel" => "Visual novel",
        other => other,
    }
    .to_string()
}

/// Descrição (em inglês: o IGDB não traduz), ano, gêneros, desenvolvedora, editora e nota.
pub fn igdb_meta(g: &serde_json::Value) -> Meta {
    let companies = |role: &str| {
        g["involved_companies"].as_array().and_then(|cs| {
            cs.iter()
                .filter(|c| c[role].as_bool() == Some(true))
                .find_map(|c| c["company"]["name"].as_str())
                .map(str::to_string)
        })
    };
    let genres: Vec<String> = g["genres"]
        .as_array()
        .map(|gs| {
            gs.iter()
                .filter_map(|x| x["name"].as_str())
                .map(igdb_genre)
                .collect()
        })
        .unwrap_or_default();
    Meta {
        name: g["name"]
            .as_str()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        desc: g["summary"]
            .as_str()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        year: g["first_release_date"]
            .as_i64()
            .map(|t| year_of(t).to_string()),
        genre: (!genres.is_empty()).then(|| genres.join(", ")),
        developer: companies("developer"),
        publisher: companies("publisher"),
        players: None,
        rating: g["total_rating"].as_f64().map(|r| (r / 100.0) as f32),
    }
}

/// Ano de uma data em segundos desde 1970 (UTC).
pub(crate) fn year_of(t: i64) -> i64 {
    // Dias -> data civil (algoritmo de Howard Hinnant).
    let z = t.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    yoe + era * 400 + i64::from(m <= 2)
}

fn enc(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nome_reduzido_para_comparar() {
        assert_eq!(norm("Chrono Trigger (USA) [!]"), "chronotrigger");
        assert_eq!(norm("Final Fantasy VI"), norm("Final Fantasy VI (Japan)"));
        assert_eq!(norm("Pokémon - Red Version"), "pokemonredversion");
    }

    #[test]
    fn hash_do_snes_tira_o_cabecalho() {
        let dir = std::env::temp_dir().join(format!("isl-ra-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let rom = vec![7u8; 8192];
        let mut with_header = vec![0u8; 512];
        with_header.extend_from_slice(&rom);
        std::fs::write(dir.join("a.sfc"), &rom).unwrap();
        std::fs::write(dir.join("b.smc"), &with_header).unwrap();
        let a = ra_hash("snes", &dir.join("a.sfc")).unwrap();
        assert_eq!(a, ra_hash("snes", &dir.join("b.smc")).unwrap());
        assert_eq!(a, format!("{:x}", Md5::digest(&rom)));
        assert!(ra_hash("psx", &dir.join("a.sfc")).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resultados_do_igdb() {
        let json = serde_json::json!([
            { "id": 1, "name": "Chrono Trigger", "first_release_date": 795225600,
              "platforms": [{ "abbreviation": "SNES" }], "cover": { "image_id": "co1" },
              "screenshots": [{ "image_id": "sc1" }], "artworks": [{ "image_id": "ar1" }] },
            { "id": 2, "name": "Chrono Cross" },
            { "id": 3 }
        ]);
        let c = igdb_candidates(&json);
        assert_eq!(c.len(), 2);
        assert_eq!(c[0].year.as_deref(), Some("1995"));
        assert_eq!(c[0].platform.as_deref(), Some("SNES"));
        assert_eq!(c[0].medias.len(), 3);
        assert!(c[0].medias[2].1.contains("t_1080p/ar1"));
        assert!(c[1].medias.is_empty() && c[1].thumb.is_none());
        // Só o nome oficial já vale: ele vira o título do jogo.
        assert_eq!(
            c[1].meta.as_ref().and_then(|m| m.name.as_deref()),
            Some("Chrono Cross")
        );
        assert!(c[1].meta.as_ref().is_some_and(|m| m.desc.is_none()));
    }

    #[test]
    fn nome_no_retroachievements_sem_etiquetas() {
        assert_eq!(
            ra_title("~Hack~ Super Mario World: The Lost Levels"),
            "Super Mario World: The Lost Levels"
        );
        assert_eq!(ra_title("~Prototype~ ~Unlicensed~ Jogo"), "Jogo");
        assert_eq!(ra_title("Chrono Trigger"), "Chrono Trigger");
    }

    #[test]
    fn dados_do_jogo_no_igdb() {
        let g = serde_json::json!({ "id": 1, "name": "Chrono Trigger", "summary": " A time travel RPG. ",
            "first_release_date": 795225600, "total_rating": 93.5,
            "genres": [{ "name": "Role-playing (RPG)" }, { "name": "Adventure" }],
            "involved_companies": [
                { "developer": true, "publisher": false, "company": { "name": "Square" } },
                { "developer": false, "publisher": true, "company": { "name": "Nintendo" } }
            ] });
        let m = igdb_meta(&g);
        assert_eq!(m.desc.as_deref(), Some("A time travel RPG."));
        assert_eq!(m.year.as_deref(), Some("1995"));
        assert_eq!(m.genre.as_deref(), Some("RPG, Aventura"));
        assert_eq!(m.developer.as_deref(), Some("Square"));
        assert_eq!(m.publisher.as_deref(), Some("Nintendo"));
        assert_eq!(year_of(0), 1970);
        assert_eq!(year_of(946_684_799), 1999);
        assert_eq!(year_of(946_684_800), 2000);
    }

    #[test]
    fn conquistas_com_progresso() {
        let json = serde_json::json!({ "ID": 319, "Title": "Chrono Trigger", "Achievements": {
            "2": { "ID": 2, "Title": "Campeão da feira", "Description": "Vença a corrida", "Points": 10,
                   "BadgeName": "222", "DisplayOrder": 2, "DateEarned": "2026-10-15 20:00:00" },
            "1": { "ID": 1, "Title": "Primeiro salto", "Description": "Portal", "Points": 5,
                   "BadgeName": "111", "DisplayOrder": 1, "DateEarned": "2026-10-14 20:00:00",
                   "DateEarnedHardcore": "2026-10-14 20:00:00" },
            "3": { "ID": "3", "Title": "Todos os finais", "Description": "", "Points": "50",
                   "BadgeName": "333", "DisplayOrder": 3 }
        } });
        let c = ra_cheevos(&json, "kid");
        assert_eq!((c.total, c.earned, c.earned_hardcore), (3, 2, 1));
        assert_eq!((c.points, c.points_earned), (65, 15));
        assert_eq!(c.list[0].title, "Primeiro salto");
        assert!(c.list[0].hardcore);
        assert!(c.list[2].badge.ends_with("/Badge/333_lock.png"));
        assert!(c.list[1].badge.ends_with("/Badge/222.png"));
        // Jogo sem conquistas: o PHP manda uma lista vazia em vez de um objeto.
        let vazio = ra_cheevos(&serde_json::json!({ "ID": 5, "Achievements": [] }), "");
        assert_eq!(vazio.total, 0);
    }

    #[test]
    fn acha_o_jogo_pelo_hash_ou_pelo_nome() {
        let games = vec![
            RaGame {
                id: 1,
                title: "Chrono Trigger".into(),
                hashes: vec!["ABC".into()],
            },
            RaGame {
                id: 2,
                title: "Chrono Trigger ~Hack~ Flames".into(),
                hashes: vec![],
            },
        ];
        assert_eq!(ra_match(&games, Some("abc"), "x").unwrap().id, 1);
        assert_eq!(
            ra_match(&games, None, "Chrono Trigger (USA)").unwrap().id,
            1
        );
        assert!(ra_match(&games, None, "Secret of Mana").is_none());

        let xeno = vec![
            RaGame {
                id: 10,
                title: "Xenosaga Episode III: Also Sprach Zarathustra".into(),
                hashes: vec![],
            },
            RaGame {
                id: 11,
                title: "Xenosaga Episode II: Jenseits von Gut und Böse".into(),
                hashes: vec![],
            },
            RaGame {
                id: 12,
                title: "~Hack~ Xenosaga Episode II Redux".into(),
                hashes: vec![],
            },
        ];
        assert_eq!(
            ra_match(&xeno, None, "Xenosaga Episode 2 (USA) (Disc 1)")
                .unwrap()
                .id,
            11
        );
        assert_eq!(
            ra_match(&xeno, None, "Xenosaga Episode III").unwrap().id,
            10
        );
        assert!(ra_match(&xeno, None, "Xenosaga Episode I").is_none());
        // Nome do arquivo sem acento e, na segunda linha, o nome oficial.
        assert_eq!(
            ra_match(
                &xeno,
                None,
                "Xenosaga Episode II - Jenseits von Gut und Bose (USA) (Disc 1)"
            )
            .unwrap()
            .id,
            11
        );
        assert_eq!(
            ra_match(
                &xeno,
                None,
                "XS3 (USA)\nXenosaga Episode III: Also sprach Zarathustra"
            )
            .unwrap()
            .id,
            10
        );
    }
}
