//! Fontes de arte que pedem chave: RetroAchievements (acha o jogo pelo hash da ROM) e IGDB (da Twitch,
//! busca por nome). As duas devolvem URLs de arte por tipo, no mesmo formato das outras fontes do scraper.

use crate::scraper::Candidate;
use md5::{Digest, Md5};
use serde::Deserialize;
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
            c if c.is_alphanumeric() => out.extend(c.to_lowercase()),
            _ => {}
        }
    }
    out
}

/// Artes de um jogo do RetroAchievements: capa, tela de título e print.
async fn ra_medias(
    client: &reqwest::Client,
    key: &str,
    id: &str,
) -> Result<Vec<(String, String)>, String> {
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
    Ok(out)
}

/// Artes do RetroAchievements para a ROM: pelo resultado escolhido, pelo hash ou pelo nome exato.
pub async fn retroachievements(
    client: &reqwest::Client,
    key: &str,
    system: &str,
    rom: &Path,
    name: &str,
    pick: Option<&str>,
    cache: &Path,
) -> Result<Vec<(String, String)>, String> {
    if let Some(id) = pick {
        return ra_medias(client, key, id).await;
    }
    let Some(console) = ra_console(system) else {
        return Ok(Vec::new());
    };
    let games = ra_games(client, key, console, cache).await?;
    let found = ra_hash(system, rom)
        .and_then(|h| {
            games
                .iter()
                .find(|g| g.hashes.iter().any(|x| x.eq_ignore_ascii_case(&h)))
        })
        .or_else(|| {
            let n = norm(name);
            games.iter().find(|g| norm(&g.title) == n)
        });
    match found {
        Some(g) => ra_medias(client, key, &g.id.to_string()).await,
        None => Ok(Vec::new()),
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
static IGDB_TOKEN: Mutex<Option<(String, String, SystemTime)>> = Mutex::new(None);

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

async fn igdb_token(client: &reqwest::Client, login: &IgdbLogin) -> Result<String, String> {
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

fn igdb_img(size: &str, id: &str) -> String {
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
        "search \"{q}\"; fields name,first_release_date,platforms.abbreviation,cover.image_id,screenshots.image_id,artworks.image_id;{filter} limit 10;"
    );
    let resp = client
        .post("https://api.igdb.com/v4/games")
        .header("Client-ID", &login.client_id)
        .bearer_auth(token)
        .body(body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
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
                    .map(|t| (1970 + t / 31_556_952).to_string()),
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
            })
        })
        .collect()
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
        assert_eq!(norm("Pokémon - Red Version"), "pokémonredversion");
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
    }
}
