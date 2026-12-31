//! Catálogo de cada plataforma, para a loja (Explorar, 0.5): todos os jogos que saíram no
//! sistema, com ou sem ROM no aparelho.
//!
//! - **IGDB** (quando há chave): nome, ano, gêneros, desenvolvedora, editora, nota, descrição e
//!   artes de todos os jogos da plataforma, em poucos pedidos de 500.
//! - **DATs do libretro** (No-Intro para cartuchos, Redump para discos): os nomes oficiais e as
//!   regiões de cada versão. Sem IGDB, o catálogo sai só deles, com ano, gênero e desenvolvedora
//!   dos `metadat` do libretro e as capas dos thumbnails do libretro.
//!
//! O catálogo pronto fica em `catalog/<sistema>.json` na pasta de dados do app e vale 30 dias.

use crate::scraper::{libretro_name, libretro_system};
use crate::sources::{IGDB_TOKEN, IgdbLogin, igdb_genre, igdb_img, igdb_platform, igdb_token, norm, year_of};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Manager;

type CmdResult<T> = Result<T, String>;

/// Quanto tempo o catálogo guardado vale antes de ser montado de novo.
const MAX_AGE_MS: u64 = 30 * 24 * 3600 * 1000;
/// Sobe quando o catálogo ganha campos novos (2: id do IGDB, data na plataforma e tipo do jogo).
const VERSION: u32 = 2;
/// Tipos do IGDB que entram (jogo, expansão independente, remake, remaster, versão expandida e
/// port). Ficam de fora DLC, coletâneas, mods, episódios, temporadas, forks, pacotes e updates.
const IGDB_TYPES: [i64; 6] = [0, 4, 8, 9, 10, 11];
const DATS: &str = "https://raw.githubusercontent.com/libretro/libretro-database/master/metadat";

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogGame {
    /// `<sistema>:<id do IGDB>` ou `<sistema>:<nome reduzido>` (só DAT).
    pub id: String,
    pub system: String,
    pub title: String,
    pub year: Option<i64>,
    pub genres: Vec<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    /// "1 jogador" ou "Multijogador".
    pub players: Option<String>,
    /// Nota de 0 a 100 (IGDB) e quantas avaliações ela junta.
    pub rating: Option<f64>,
    pub rating_count: u32,
    /// Descrição em inglês (o IGDB não traduz).
    pub summary: Option<String>,
    pub cover: Option<String>,
    pub screenshot: Option<String>,
    pub art: Option<String>,
    /// Regiões em que saiu, em português ("EUA", "Europa", "Japão"...).
    pub regions: Vec<String>,
    /// Nomes das versões nos DATs ("Chrono Trigger (USA)"), para achar a ROM na biblioteca.
    pub names: Vec<String>,
    /// Nome reduzido (sem acento, pontuação nem parênteses), para comparar com a biblioteca.
    pub key: String,
    /// Id do jogo no IGDB: o mesmo em todas as plataformas, para a loja achar o jogo repetido.
    #[serde(default)]
    pub igdb_id: Option<u64>,
    /// Quando saiu nesta plataforma (ms desde 1970), para a loja preferir a versão original.
    #[serde(default)]
    pub released_ms: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    /// Versão do formato: catálogo guardado de uma versão antiga é montado de novo.
    #[serde(default)]
    pub version: u32,
    pub system: String,
    pub built_at_ms: u64,
    /// "igdb" (IGDB com os DATs) ou "dat" (só os DATs).
    pub source: String,
    pub games: Vec<CatalogGame>,
    /// Avisos da montagem (DAT que não baixou, IGDB fora...).
    pub notes: Vec<String>,
}

/// Onde ficam os DATs do sistema no libretro-database: `no-intro` (cartuchos) ou `redump` (discos).
fn dat_dir(system: &str) -> Option<&'static str> {
    Some(match system {
        "gb" | "snes" | "gba" | "wonderswancolor" | "n3ds" => "no-intro",
        "psx" | "ps2" | "psp" | "saturn" | "dreamcast" | "segacd" | "gc" | "wii" => "redump",
        _ => return None,
    })
}

fn dat_system(system: &str) -> Option<&'static str> {
    match system {
        "n3ds" => Some("Nintendo - Nintendo 3DS"),
        s => libretro_system(s),
    }
}

/// Nome do jogo sem os parênteses e colchetes ("Chrono Trigger (USA) (Rev 1)" -> "Chrono Trigger").
pub fn base_title(name: &str) -> String {
    let mut out = String::new();
    let mut depth = 0i32;
    for c in name.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth > 0 => {}
            c => out.push(c),
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Chave para comparar nomes: "The Legend of Zelda: A Link to the Past" e
/// "Legend of Zelda, The - A Link to the Past (USA)" dão a mesma.
pub fn title_key(name: &str) -> String {
    let base = base_title(name);
    let lower = base.to_lowercase();
    let mut t = lower.replace(", the", "").replace('&', " and ");
    if let Some(rest) = t.strip_prefix("the ") {
        t = rest.to_string();
    }
    norm(&t)
}

/// Versões que não entram no catálogo (protótipos, demos, piratas...).
fn skip_version(name: &str) -> bool {
    const TAGS: [&str; 14] = [
        "(beta", "(proto", "(demo", "(sample", "(pirate", "(unl", "(aftermarket", "(program", "[bios]",
        "(kiosk", "(test", "(debug", "(competition", "(promo",
    ];
    let lower = name.to_lowercase();
    TAGS.iter().any(|t| lower.contains(t))
}

fn region_pt(r: &str) -> String {
    match r.trim() {
        "USA" => "EUA",
        "Europe" => "Europa",
        "Japan" => "Japão",
        "World" => "Mundo",
        "Brazil" => "Brasil",
        "Korea" => "Coreia",
        "Germany" => "Alemanha",
        "France" => "França",
        "Spain" => "Espanha",
        "Italy" => "Itália",
        "Asia" => "Ásia",
        "China" => "China",
        "Australia" => "Austrália",
        "Hong Kong" => "Hong Kong",
        "Taiwan" => "Taiwan",
        "Canada" => "Canadá",
        "Netherlands" => "Holanda",
        "Sweden" => "Suécia",
        "Russia" => "Rússia",
        other => other,
    }
    .to_string()
}

/// Uma entrada `game ( ... )` de um DAT do clrmamepro: os campos de texto do primeiro nível.
fn parse_dat(text: &str) -> Vec<HashMap<String, String>> {
    let mut out = Vec::new();
    let mut cur: Option<HashMap<String, String>> = None;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with("game (") {
            cur = Some(HashMap::new());
        } else if t == ")" {
            if let Some(g) = cur.take() {
                out.push(g);
            }
        } else if let Some(g) = cur.as_mut() {
            if t.starts_with("rom (") {
                // `serial` também aparece dentro do rom: só guarda se ainda não tem.
                continue;
            }
            if let Some((k, v)) = t.split_once(' ') {
                let v = v.trim().trim_matches('"').to_string();
                g.entry(k.to_string()).or_insert(v);
            }
        }
    }
    out
}

/// Um jogo dos DATs: as versões (nomes e regiões) juntas pelo nome sem parênteses.
#[derive(Default, Clone)]
struct DatGroup {
    title: String,
    names: Vec<String>,
    regions: Vec<String>,
    year: Option<i64>,
    genre: Option<String>,
    developer: Option<String>,
}

/// Ordem das versões: a dos EUA primeiro (é a que o libretro mais tem capa), depois Mundo e Europa.
fn region_rank(name: &str) -> u8 {
    if name.contains("(USA") {
        0
    } else if name.contains("(World") {
        1
    } else if name.contains("(Europe") || name.contains("Brazil") {
        2
    } else {
        3
    }
}

fn dat_groups(main: &str, meta: &[(String, String)]) -> HashMap<String, DatGroup> {
    let mut groups: HashMap<String, DatGroup> = HashMap::new();
    for g in parse_dat(main) {
        let Some(name) = g.get("name") else { continue };
        if skip_version(name) {
            continue;
        }
        let key = title_key(name);
        if key.is_empty() {
            continue;
        }
        let e = groups.entry(key).or_insert_with(|| DatGroup { title: base_title(name), ..Default::default() });
        if !e.names.contains(name) {
            e.names.push(name.clone());
        }
        for r in g.get("region").map(|r| r.split([',', '/']).map(region_pt).filter(|r| !r.is_empty()).collect::<Vec<_>>()).unwrap_or_default() {
            if !e.regions.contains(&r) {
                e.regions.push(r);
            }
        }
    }
    for g in groups.values_mut() {
        g.names.sort_by_key(|n| (region_rank(n), n.len()));
        // O título que aparece: o da versão preferida, sem parênteses.
        if let Some(first) = g.names.first() {
            g.title = base_title(first);
        }
    }
    // metadat: genre/releaseyear/developer, com o nome da versão no `comment`.
    for (kind, text) in meta {
        for m in parse_dat(text) {
            let (Some(name), Some(v)) = (m.get("comment"), m.get(kind.as_str())) else { continue };
            let Some(g) = groups.get_mut(&title_key(name)) else { continue };
            match kind.as_str() {
                "genre" if g.genre.is_none() => g.genre = Some(v.clone()),
                "developer" if g.developer.is_none() => g.developer = Some(v.clone()),
                "releaseyear" if g.year.is_none() => g.year = v.parse().ok(),
                _ => {}
            }
        }
    }
    groups
}

fn http() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .user_agent("Iserlohn")
        .build()
        .unwrap_or_default()
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

async fn fetch_text(client: &reqwest::Client, url: &str) -> Result<String, String> {
    let resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("{} respondeu {}", url, resp.status().as_u16()));
    }
    resp.text().await.map_err(|e| e.to_string())
}

/// Os DATs do sistema: o principal e os `metadat` que existirem.
async fn load_dats(client: &reqwest::Client, system: &str, notes: &mut Vec<String>) -> HashMap<String, DatGroup> {
    let (Some(dir), Some(name)) = (dat_dir(system), dat_system(system)) else {
        return HashMap::new();
    };
    let file = url_encode(name);
    let main = match fetch_text(client, &format!("{DATS}/{dir}/{file}.dat")).await {
        Ok(t) => t,
        Err(e) => {
            notes.push(format!("DAT do {dir} não baixou: {e}"));
            return HashMap::new();
        }
    };
    let mut meta = Vec::new();
    for kind in ["releaseyear", "genre", "developer"] {
        if let Ok(t) = fetch_text(client, &format!("{DATS}/{kind}/{file}.dat")).await {
            meta.push((kind.to_string(), t));
        }
    }
    dat_groups(&main, &meta)
}

/// Todos os jogos da plataforma no IGDB, de 500 em 500 (sem versões nem DLCs).
async fn load_igdb(client: &reqwest::Client, login: &IgdbLogin, platform: u32) -> Result<Vec<serde_json::Value>, String> {
    let token = igdb_token(client, login).await?;
    let mut all = Vec::new();
    for page in 0..40 {
        let body = format!(
            "fields name,summary,first_release_date,game_type,category,release_dates.platform,release_dates.date,genres.name,involved_companies.company.name,involved_companies.developer,involved_companies.publisher,total_rating,total_rating_count,cover.image_id,screenshots.image_id,artworks.image_id,game_modes.name; where platforms = ({platform}) & version_parent = null & parent_game = null; sort id asc; limit 500; offset {};",
            page * 500
        );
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
            if resp.status() != 429 || tries == 4 {
                break resp;
            }
            tries += 1;
            tokio::time::sleep(Duration::from_millis(500 * tries)).await;
        };
        if resp.status() == 401 || resp.status() == 403 {
            *IGDB_TOKEN.lock().unwrap() = None;
            return Err("IGDB recusou a chave".into());
        }
        if !resp.status().is_success() {
            return Err(format!("IGDB respondeu {}", resp.status().as_u16()));
        }
        let json: serde_json::Value = resp.json().await.map_err(|e| format!("IGDB: {e}"))?;
        let n = json.as_array().map(|a| a.len()).unwrap_or(0);
        all.extend(json.as_array().cloned().unwrap_or_default());
        if n < 500 {
            break;
        }
        // 4 pedidos por segundo no máximo.
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    Ok(all)
}

fn libretro_img(system: &str, kind: &str, name: &str) -> Option<String> {
    let sys = dat_system(system)?;
    Some(format!(
        "https://thumbnails.libretro.com/{}/{kind}/{}.png",
        url_encode(sys),
        url_encode(&libretro_name(name))
    ))
}

/// Tipo do jogo no IGDB (`game_type`, ou o antigo `category`); sem tipo conta como jogo.
fn igdb_type(g: &serde_json::Value) -> i64 {
    g["game_type"].as_i64().or_else(|| g["game_type"]["id"].as_i64()).or_else(|| g["category"].as_i64()).unwrap_or(0)
}

fn from_igdb(system: &str, g: &serde_json::Value, dat: Option<&DatGroup>) -> Option<CatalogGame> {
    if !IGDB_TYPES.contains(&igdb_type(g)) {
        return None;
    }
    let title = g["name"].as_str()?.trim().to_string();
    // Data em que saiu nesta plataforma (o `first_release_date` é a primeira em qualquer uma).
    let platform = igdb_platform(system).map(i64::from);
    let released = g["release_dates"]
        .as_array()
        .and_then(|rs| {
            rs.iter()
                .filter(|r| platform.is_some() && r["platform"].as_i64() == platform)
                .filter_map(|r| r["date"].as_i64())
                .min()
        })
        .or_else(|| g["first_release_date"].as_i64());
    let companies = |role: &str| {
        g["involved_companies"].as_array().and_then(|cs| {
            cs.iter()
                .filter(|c| c[role].as_bool() == Some(true))
                .find_map(|c| c["company"]["name"].as_str())
                .map(str::to_string)
        })
    };
    let modes: Vec<&str> = g["game_modes"]
        .as_array()
        .map(|m| m.iter().filter_map(|x| x["name"].as_str()).collect())
        .unwrap_or_default();
    let players = if modes.iter().any(|m| m.contains("Multiplayer") || m.contains("Co-operative") || m.contains("Split screen")) {
        Some("Multijogador".to_string())
    } else if modes.contains(&"Single player") {
        Some("1 jogador".to_string())
    } else {
        None
    };
    let first = |field: &str| g[field][0]["image_id"].as_str().map(str::to_string);
    let dat_name = dat.and_then(|d| d.names.first());
    Some(CatalogGame {
        id: format!("{system}:{}", g["id"]),
        system: system.into(),
        key: title_key(&title),
        igdb_id: g["id"].as_u64(),
        released_ms: released.map(|s| s * 1000),
        year: released.map(year_of).or(dat.and_then(|d| d.year)),
        genres: g["genres"]
            .as_array()
            .map(|gs| gs.iter().filter_map(|x| x["name"].as_str()).map(igdb_genre).collect())
            .unwrap_or_default(),
        developer: companies("developer").or(dat.and_then(|d| d.developer.clone())),
        publisher: companies("publisher"),
        players,
        rating: g["total_rating"].as_f64(),
        rating_count: g["total_rating_count"].as_u64().unwrap_or(0) as u32,
        summary: g["summary"].as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        cover: g["cover"]["image_id"]
            .as_str()
            .map(|c| igdb_img("t_cover_big", c))
            .or_else(|| dat_name.and_then(|n| libretro_img(system, "Named_Boxarts", n))),
        screenshot: first("screenshots")
            .map(|s| igdb_img("t_screenshot_big", &s))
            .or_else(|| dat_name.and_then(|n| libretro_img(system, "Named_Snaps", n))),
        art: first("artworks").map(|a| igdb_img("t_1080p", &a)),
        regions: dat.map(|d| d.regions.clone()).unwrap_or_default(),
        names: dat.map(|d| d.names.clone()).unwrap_or_default(),
        title,
    })
}

fn from_dat(system: &str, key: &str, d: &DatGroup) -> CatalogGame {
    let name = d.names.first().cloned().unwrap_or_default();
    CatalogGame {
        id: format!("{system}:{key}"),
        system: system.into(),
        title: d.title.clone(),
        key: key.into(),
        year: d.year,
        genres: d.genre.iter().map(|g| igdb_genre(g)).collect(),
        developer: d.developer.clone(),
        cover: libretro_img(system, "Named_Boxarts", &name),
        screenshot: libretro_img(system, "Named_Snaps", &name),
        regions: d.regions.clone(),
        names: d.names.clone(),
        ..Default::default()
    }
}

/// Junta o IGDB com os DATs. Com IGDB, o catálogo é a lista dele (cada jogo uma vez, com as
/// versões dos DATs quando o nome bate). Sem IGDB, é a lista dos DATs.
fn merge(system: &str, igdb: Option<&[serde_json::Value]>, dats: &HashMap<String, DatGroup>) -> Vec<CatalogGame> {
    let mut games: Vec<CatalogGame> = match igdb {
        Some(list) => {
            // Chave do nome -> posição na lista.
            let mut seen: HashMap<String, usize> = HashMap::new();
            list.iter()
                .filter_map(|g| {
                    let key = title_key(g["name"].as_str()?);
                    from_igdb(system, g, dats.get(&key))
                })
                .collect::<Vec<_>>()
                .into_iter()
                // O IGDB às vezes tem o mesmo jogo duas vezes (port ou remaster com outro id):
                // fica o original (o que saiu antes nesta plataforma), e no empate o mais avaliado.
                .fold(Vec::<CatalogGame>::new(), |mut acc, g| {
                    if let Some(prev) = seen.get(&g.key).map(|&i| &mut acc[i]) {
                        let when = |x: &CatalogGame| x.released_ms.unwrap_or(i64::MAX);
                        if (when(&g), std::cmp::Reverse(g.rating_count)) < (when(prev), std::cmp::Reverse(prev.rating_count)) {
                            *prev = g;
                        }
                    } else {
                        seen.insert(g.key.clone(), acc.len());
                        acc.push(g);
                    }
                    acc
                })
        }
        None => dats.iter().map(|(k, d)| from_dat(system, k, d)).collect(),
    };
    games.sort_by_key(|a| a.title.to_lowercase());
    games
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn cache_path(dir: &Path, system: &str) -> PathBuf {
    dir.join("catalog").join(format!("{system}.json"))
}

/// Catálogo de uma plataforma: o guardado, se tem menos de 30 dias (e `refresh` é falso), ou um
/// novo, montado pelo IGDB e pelos DATs. Sem rede, volta o guardado mesmo velho.
#[tauri::command]
pub async fn catalog(app: tauri::AppHandle, system: String, igdb: Option<IgdbLogin>, refresh: Option<bool>) -> CmdResult<Catalog> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let path = cache_path(&dir, &system);
    let cached: Option<Catalog> = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let has_igdb = igdb.as_ref().is_some_and(|l| !l.client_id.is_empty() && !l.client_secret.is_empty());
    if let Some(c) = cached.as_ref() {
        let fresh = now_ms().saturating_sub(c.built_at_ms) < MAX_AGE_MS;
        // Um catálogo só de DAT é refeito quando a chave do IGDB aparece.
        let upgrade = (has_igdb && c.source == "dat") || c.version < VERSION;
        if fresh && !upgrade && !refresh.unwrap_or(false) {
            return Ok(cached.expect("conferido acima"));
        }
    }
    let built = build(&system, igdb.filter(|_| has_igdb)).await;
    match built {
        // O IGDB falhou agora e só vieram os DATs: o guardado, com notas e descrições, é melhor.
        Ok(c) if has_igdb && c.source == "dat" && cached.as_ref().is_some_and(|k| k.source == "igdb" && k.version == VERSION) => {
            Ok(cached.expect("conferido acima"))
        }
        Ok(c) if !c.games.is_empty() => {
            std::fs::create_dir_all(path.parent().expect("tem pasta")).map_err(|e| e.to_string())?;
            let _ = crate::sync::write_safe(&path, &serde_json::to_vec(&c).map_err(|e| e.to_string())?);
            Ok(c)
        }
        Ok(c) => cached.ok_or_else(|| c.notes.first().cloned().unwrap_or_else(|| "Nenhum jogo achado para este sistema".into())),
        Err(e) => cached.ok_or(e),
    }
}

async fn build(system: &str, igdb: Option<IgdbLogin>) -> Result<Catalog, String> {
    let client = http();
    let mut notes = Vec::new();
    let dats = load_dats(&client, system, &mut notes).await;
    let mut source = "dat";
    let list = match (igdb, igdb_platform(system)) {
        (Some(login), Some(p)) => match load_igdb(&client, &login, p).await {
            Ok(l) if !l.is_empty() => {
                source = "igdb";
                Some(l)
            }
            Ok(_) => None,
            Err(e) => {
                notes.push(e);
                None
            }
        },
        _ => None,
    };
    if list.is_none() && dats.is_empty() {
        return Err(notes.first().cloned().unwrap_or_else(|| "Este sistema ainda não tem catálogo".into()));
    }
    Ok(Catalog {
        version: VERSION,
        system: system.into(),
        built_at_ms: now_ms(),
        source: source.into(),
        games: merge(system, list.as_deref(), &dats),
        notes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAT: &str = r#"clrmamepro (
	name "Nintendo - Super Nintendo Entertainment System"
)

game (
	name "Chrono Trigger (USA)"
	region "USA"
	rom ( name "Chrono Trigger (USA).sfc" size 4194304 crc 2D206BF7 )
)
game (
	name "Chrono Trigger (Japan)"
	region "Japan"
	rom ( name "Chrono Trigger (Japan).sfc" size 4194304 crc 4D014C20 )
)
game (
	name "Chrono Trigger (USA) (Beta)"
	region "USA"
	rom ( name "Chrono Trigger (USA) (Beta).sfc" size 4194304 crc 00000000 )
)
game (
	name "Legend of Zelda, The - A Link to the Past (USA)"
	region "USA"
	rom ( name "Legend of Zelda, The - A Link to the Past (USA).sfc" size 1048576 crc 777AAC2F )
)
"#;

    const YEARS: &str = r#"
game (
	comment "Chrono Trigger (Japan)"
	releaseyear "1995"
	rom ( crc 4D014C20 )
)
"#;

    #[test]
    fn chaves_de_nome() {
        assert_eq!(title_key("Legend of Zelda, The - A Link to the Past (USA)"), title_key("The Legend of Zelda: A Link to the Past"));
        assert_eq!(title_key("Mario & Luigi"), title_key("Mario and Luigi"));
        assert_eq!(base_title("Chrono Trigger (USA) (Rev 1)"), "Chrono Trigger");
    }

    #[test]
    fn dats_juntam_as_versoes() {
        let g = dat_groups(DAT, &[("releaseyear".into(), YEARS.into())]);
        let ct = &g[&title_key("Chrono Trigger")];
        assert_eq!(ct.names, vec!["Chrono Trigger (USA)", "Chrono Trigger (Japan)"]);
        assert_eq!(ct.regions, vec!["EUA", "Japão"]);
        assert_eq!(ct.year, Some(1995));
        assert_eq!(g.len(), 2);
    }

    #[test]
    fn igdb_com_dat() {
        let dats = dat_groups(DAT, &[]);
        let igdb: Vec<serde_json::Value> = serde_json::from_str(
            r#"[{"id":1234,"name":"The Legend of Zelda: A Link to the Past","first_release_date":690940800,
                "genres":[{"name":"Adventure"}],"total_rating":93.1,"total_rating_count":400,
                "involved_companies":[{"developer":true,"publisher":true,"company":{"name":"Nintendo EAD"}}],
                "game_modes":[{"name":"Single player"}],"cover":{"image_id":"co3vzn"}},
               {"id":99,"name":"Terranigma","total_rating":85.0,"total_rating_count":40}]"#,
        )
        .unwrap();
        let games = merge("snes", Some(&igdb), &dats);
        assert_eq!(games.len(), 2);
        let z = games.iter().find(|g| g.id == "snes:1234").unwrap();
        assert_eq!(z.year, Some(1991));
        assert_eq!(z.genres, vec!["Aventura"]);
        assert_eq!(z.names, vec!["Legend of Zelda, The - A Link to the Past (USA)"]);
        assert_eq!(z.players.as_deref(), Some("1 jogador"));
        assert_eq!(z.cover.as_deref(), Some("https://images.igdb.com/igdb/image/upload/t_cover_big/co3vzn.jpg"));
        // Sem DAT nem capa no IGDB: sem capa (o libretro precisa do nome da versão).
        let t = games.iter().find(|g| g.title == "Terranigma").unwrap();
        assert!(t.cover.is_none() && t.names.is_empty());
    }

    #[test]
    fn sem_repetidos_e_com_o_original() {
        // SNES é a plataforma 19 no IGDB.
        let igdb: Vec<serde_json::Value> = serde_json::from_str(
            r#"[{"id":10,"name":"Street Fighter II","game_type":11,"total_rating_count":90,
                 "release_dates":[{"platform":19,"date":800000000}]},
                {"id":11,"name":"Street Fighter II","game_type":0,"total_rating_count":20,
                 "release_dates":[{"platform":19,"date":700000000},{"platform":6,"date":600000000}]},
                {"id":12,"name":"Super Mario All-Stars + Super Mario World","game_type":3},
                {"id":13,"name":"Terranigma","category":0}]"#,
        )
        .unwrap();
        let games = merge("snes", Some(&igdb), &HashMap::new());
        assert_eq!(games.iter().map(|g| g.title.as_str()).collect::<Vec<_>>(), vec!["Street Fighter II", "Terranigma"]);
        let sf = &games[0];
        assert_eq!(sf.igdb_id, Some(11), "fica o que saiu antes no SNES");
        assert_eq!(sf.released_ms, Some(700000000000), "a data do SNES, não a do PC");
        assert_eq!(sf.year, Some(1992));
    }

    #[test]
    fn so_dat() {
        let games = merge("snes", None, &dat_groups(DAT, &[]));
        assert_eq!(games.len(), 2);
        assert_eq!(games[0].title, "Chrono Trigger");
        assert!(games[0].cover.as_deref().unwrap().contains("Named_Boxarts/Chrono%20Trigger%20%28USA%29.png"));
    }
}

/// Monta o catálogo de verdade (só DATs, sem IGDB): `cargo test -p iserlohn-client catalogo_real -- --ignored --nocapture`.
#[cfg(test)]
mod real {
    #[test]
    #[ignore]
    fn catalogo_real() {
        for sys in ["snes", "psx", "ps2", "gba"] {
            let t = std::time::Instant::now();
            let c = tauri::async_runtime::block_on(super::build(sys, None)).unwrap();
            let bytes = serde_json::to_vec(&c).unwrap().len();
            println!("{sys}: {} jogos, {} KB, {:?}, avisos {:?}", c.games.len(), bytes / 1024, t.elapsed(), c.notes);
            for g in c.games.iter().filter(|g| g.title.starts_with("Chrono") || g.title.starts_with("Final Fantasy")).take(5) {
                println!("  {} {:?} {:?} {:?} {:?}", g.title, g.year, g.genres, g.regions, g.names);
            }
        }
    }
}
