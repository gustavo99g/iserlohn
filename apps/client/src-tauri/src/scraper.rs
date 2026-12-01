//! Scraper próprio: baixa capa, print, tela de título, fanart e logo de cada jogo para a memória
//! interna do app, sem depender do ES-DE. As fontes, na ordem em que são tentadas:
//!
//! 1. RetroAchievements, com a chave (acha o jogo pelo hash da ROM ou pelo nome exato);
//! 2. thumbnails do libretro (sem chave; o nome do arquivo precisa estar no padrão No-Intro/Redump);
//! 3. IGDB, com o Client ID da Twitch (busca pelo nome; traz também descrição e nome oficial);
//! 4. SteamGridDB, com a chave da pessoa, para fanart e logo.
//!
//! As artes ficam em `<dados do app>/media/<sistema>/<covers|screenshots|...>/<nome do jogo>.<ext>`,
//! o mesmo formato do `downloaded_media` do ES-DE, e a leitura da biblioteca prefere estas.

use crate::library::Meta;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Os tipos de arte e a pasta de cada um (iguais às do ES-DE).
pub const KINDS: &[(&str, &str)] = &[
    ("cover", "covers"),
    ("screenshot", "screenshots"),
    ("titlescreen", "titlescreens"),
    ("fanart", "fanart"),
    ("marquee", "marquees"),
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeRequest {
    /// Id do sistema no padrão do ES-DE (`snes`, `psx`...).
    pub system: String,
    /// Nome do jogo sem extensão, como a biblioteca guarda (para discos, sem o "(Disc 1)").
    pub stem: String,
    /// Arquivo da ROM (o RetroAchievements acha o jogo pelo hash dele).
    pub rom_path: String,
    /// Título limpo, para buscar no SteamGridDB.
    pub title: String,
    /// Quais artes faltam: `cover`, `screenshot`, `titlescreen`, `fanart`, `marquee`;
    /// `meta` pede também o nome oficial, a descrição, o ano e o gênero (RetroAchievements e IGDB).
    pub want: Vec<String>,
    #[serde(default)]
    pub steamgriddb_key: String,
    /// Fonte escolhida na tela de busca: `retroachievements`, `libretro`, `igdb`, `steamgriddb` ou vazio (todas, na ordem).
    #[serde(default)]
    pub source: String,
    /// Nome digitado na tela de busca. Vazio: cada fonte usa o nome do arquivo / título.
    #[serde(default)]
    pub query: String,
    /// Resultado escolhido na lista da busca: baixa dele, sem buscar de novo.
    #[serde(default)]
    pub pick: Option<Candidate>,
    /// Chave da API web do RetroAchievements.
    #[serde(default)]
    pub ra_key: String,
    /// Client ID e Client Secret da Twitch, para o IGDB.
    #[serde(default)]
    pub igdb: Option<crate::sources::IgdbLogin>,
    /// Pasta de cache do app (lista de jogos do RetroAchievements); quem chama preenche.
    #[serde(skip)]
    pub cache: PathBuf,
}

/// Um jogo achado na busca por nome, para a pessoa escolher.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    /// `retroachievements`, `igdb` ou `steamgriddb`.
    pub source: String,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub year: Option<String>,
    /// Plataforma, quando a fonte diz (o SteamGridDB não separa por sistema).
    #[serde(default)]
    pub platform: Option<String>,
    /// Miniatura da capa, para mostrar na lista.
    #[serde(default)]
    pub thumb: Option<String>,
    /// Artes já achadas (o IGDB traz tudo na busca): tipo e URL.
    #[serde(default)]
    pub medias: Vec<(String, String)>,
    /// Descrição, ano, gênero... quando a fonte traz (IGDB).
    #[serde(default)]
    pub meta: Option<Meta>,
}

#[derive(Debug, Default, Serialize)]
pub struct SearchResult {
    pub candidates: Vec<Candidate>,
    pub errors: Vec<String>,
}

impl ScrapeRequest {
    fn igdb_login(&self) -> Option<&crate::sources::IgdbLogin> {
        self.igdb
            .as_ref()
            .filter(|l| !l.client_id.is_empty() && !l.client_secret.is_empty())
    }
    fn pick_of(&self, source: &str) -> Option<&Candidate> {
        self.pick.as_ref().filter(|p| p.source == source)
    }
    fn uses(&self, source: &str) -> bool {
        self.source.is_empty() || self.source == "auto" || self.source == source
    }
    fn query(&self) -> Option<&str> {
        Some(self.query.trim()).filter(|q| !q.is_empty())
    }
}

#[derive(Debug, Default, Serialize)]
pub struct ScrapeResult {
    /// Artes baixadas, com a fonte de cada uma (`cover: libretro`).
    pub got: Vec<String>,
    /// Artes que nenhuma fonte tinha.
    pub missed: Vec<String>,
    /// Problemas de rede ou de credencial, para mostrar ao usuário.
    pub errors: Vec<String>,
    /// Buscas por nome que trouxeram um jogo com outro nome ("IGDB: Chrono Cross"): pode ser o jogo errado.
    pub unsure: Vec<String>,
}

/// O jogo achado pela busca tem outro nome que o da ROM: vale a pessoa conferir.
fn doubtful(found: &str, title: &str) -> bool {
    crate::sources::norm(found) != crate::sources::norm(title)
}

/// Nome de cada sistema nos thumbnails do libretro.
pub fn libretro_system(id: &str) -> Option<&'static str> {
    Some(match id {
        "gb" => "Nintendo - Game Boy",
        "snes" => "Nintendo - Super Nintendo Entertainment System",
        "gba" => "Nintendo - Game Boy Advance",
        "gc" => "Nintendo - GameCube",
        "wii" => "Nintendo - Wii",
        "segacd" => "Sega - Mega-CD - Sega CD",
        "saturn" => "Sega - Saturn",
        "dreamcast" => "Sega - Dreamcast",
        "psx" => "Sony - PlayStation",
        "ps2" => "Sony - PlayStation 2",
        "psp" => "Sony - PlayStation Portable",
        "wonderswancolor" => "Bandai - WonderSwan Color",
        _ => return None,
    })
}

/// O libretro troca `&*/:`<>?\|"` por `_` no nome do arquivo.
pub fn libretro_name(stem: &str) -> String {
    stem.chars()
        .map(|c| if "&*/:`<>?\\|\"".contains(c) { '_' } else { c })
        .collect()
}

/// Codifica um pedaço de caminho de URL (espaços, parênteses, acentos).
fn encode(s: &str) -> String {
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

fn kind_dir(kind: &str) -> Option<&'static str> {
    KINDS.iter().find(|(k, _)| *k == kind).map(|(_, d)| *d)
}

/// Extensão pela assinatura do arquivo (as fontes nem sempre dizem o formato certo).
fn ext_of(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        Some("png")
    } else if bytes.starts_with(&[0xFF, 0xD8]) {
        Some("jpg")
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

/// Grava a arte e apaga versões antigas com outra extensão.
fn save(dir: &Path, system: &str, kind: &str, stem: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let ext = ext_of(bytes).ok_or("arquivo baixado não é imagem")?;
    let folder = dir
        .join(system)
        .join(kind_dir(kind).ok_or("tipo de arte desconhecido")?);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    for old in ["png", "jpg", "webp"] {
        let _ = std::fs::remove_file(folder.join(format!("{stem}.{old}")));
    }
    let path = folder.join(format!("{stem}.{ext}"));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path)
}

async fn get_bytes(client: &reqwest::Client, url: &str) -> Result<Option<Vec<u8>>, String> {
    let resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if resp.status() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    Ok(ext_of(&bytes).map(|_| bytes.to_vec()))
}

/// Junta os dados achados: a primeira fonte vale, as seguintes só completam o que falta.
fn merge_meta(meta: &mut Option<(Meta, &'static str)>, m: Option<Meta>, source: &'static str) {
    if let Some(m) = m {
        match meta {
            Some((have, _)) => have.fill(&m),
            None => *meta = Some((m, source)),
        }
    }
}

/// Grava os dados do jogo em `<dir>/<sistema>/meta/<nome>.json`, para a biblioteca ler.
fn save_meta(dir: &Path, system: &str, stem: &str, meta: &Meta) -> Result<(), String> {
    let folder = dir.join(system).join("meta");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let json = serde_json::to_vec_pretty(meta).map_err(|e| e.to_string())?;
    std::fs::write(folder.join(format!("{stem}.json")), json).map_err(|e| e.to_string())
}

const SGDB: &str = "https://www.steamgriddb.com/api/v2";

/// Jogos do SteamGridDB com esse nome (a busca do próprio site).
async fn steamgriddb_search(
    client: &reqwest::Client,
    title: &str,
    key: &str,
) -> Result<Vec<serde_json::Value>, String> {
    let resp = client
        .get(format!("{SGDB}/search/autocomplete/{}", encode(title)))
        .bearer_auth(key)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if resp.status() == 401 {
        return Err("SteamGridDB recusou a chave".into());
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| format!("SteamGridDB: {e}"))?;
    Ok(json["data"].as_array().cloned().unwrap_or_default())
}

/// Capa, fanart (hero) e logo do SteamGridDB: do jogo escolhido, ou do primeiro achado pelo título.
async fn steamgriddb(
    client: &reqwest::Client,
    title: &str,
    pick: Option<&str>,
    key: &str,
    want: &[&str],
) -> Result<(Option<String>, Vec<(String, String)>), String> {
    let api = SGDB;
    let get = |url: String| client.get(url).bearer_auth(key).send();
    // Sem escolha, fica com o primeiro da busca (e devolve o nome dele, para conferir).
    let mut name = None;
    let id = match pick {
        Some(id) => id.to_string(),
        None => {
            let games = steamgriddb_search(client, title, key).await?;
            let Some(g) = games.first().filter(|g| g["id"].as_u64().is_some()) else {
                return Ok((None, Vec::new()));
            };
            name = g["name"].as_str().map(str::to_string);
            g["id"].as_u64().unwrap_or_default().to_string()
        }
    };
    let mut out = Vec::new();
    for (kind, path) in [
        ("cover", "grids/game/{id}?dimensions=600x900"),
        ("fanart", "heroes/game/{id}"),
        ("marquee", "logos/game/{id}"),
    ] {
        if !want.contains(&kind) {
            continue;
        }
        let resp = get(format!("{api}/{}", path.replace("{id}", &id)))
            .await
            .map_err(|e| e.to_string())?;
        let json: serde_json::Value = resp.json().await.unwrap_or_default();
        if let Some(url) = json["data"][0]["url"].as_str() {
            out.push((kind.to_string(), url.to_string()));
        }
    }
    Ok((name, out))
}

/// Baixa as artes que faltam de um jogo. Cada fonte só é consultada para o que ainda falta.
pub async fn scrape(dir: &Path, req: ScrapeRequest) -> ScrapeResult {
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Iserlohn")
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return ScrapeResult {
                errors: vec![e.to_string()],
                missed: req.want.clone(),
                ..Default::default()
            };
        }
    };
    let mut result = ScrapeResult::default();
    let mut want: Vec<String> = req
        .want
        .iter()
        .filter(|k| kind_dir(k).is_some())
        .cloned()
        .collect();
    let want_meta = req.want.iter().any(|k| k == "meta");
    let mut meta: Option<(Meta, &str)> = None;
    let take = |kind: &str,
                source: &str,
                bytes: &[u8],
                want: &mut Vec<String>,
                result: &mut ScrapeResult| {
        match save(dir, &req.system, kind, &req.stem, bytes) {
            Ok(_) => {
                want.retain(|k| k != kind);
                result.got.push(format!("{kind}: {source}"));
            }
            Err(e) => result.errors.push(e),
        }
    };

    // 1) RetroAchievements (nome oficial, capa, tela de título e print; acha pelo hash da ROM)
    if !req.ra_key.is_empty()
        && req.uses("retroachievements")
        && (want_meta
            || want
                .iter()
                .any(|k| k == "cover" || k == "titlescreen" || k == "screenshot"))
    {
        let name = req.query().unwrap_or(&req.stem);
        let pick = req.pick_of("retroachievements").map(|p| p.id.as_str());
        match crate::sources::retroachievements(
            &client,
            &req.ra_key,
            &req.system,
            Path::new(&req.rom_path),
            name,
            pick,
            &req.cache,
        )
        .await
        {
            Ok((title, urls)) => {
                if want_meta {
                    let m = title.map(|name| Meta {
                        name: Some(name),
                        ..Default::default()
                    });
                    merge_meta(&mut meta, m, "RetroAchievements");
                }
                for (kind, url) in urls {
                    if !want.contains(&kind) {
                        continue;
                    }
                    match get_bytes(&client, &url).await {
                        Ok(Some(b)) => take(&kind, "RetroAchievements", &b, &mut want, &mut result),
                        Ok(None) => {}
                        Err(e) => result.errors.push(format!("RetroAchievements: {e}")),
                    }
                }
            }
            Err(e) => result.errors.push(e),
        }
    }

    // 2) libretro (capa, print e tela de título)
    if let Some(sys) = libretro_system(&req.system).filter(|_| req.uses("libretro")) {
        let base = req.query().unwrap_or(&req.stem);
        let names = [
            libretro_name(base),
            libretro_name(&format!("{base} (Disc 1)")),
        ];
        for (kind, folder) in [
            ("cover", "Named_Boxarts"),
            ("screenshot", "Named_Snaps"),
            ("titlescreen", "Named_Titles"),
        ] {
            if !want.iter().any(|k| k == kind) {
                continue;
            }
            for name in &names {
                let url = format!(
                    "https://thumbnails.libretro.com/{}/{folder}/{}.png",
                    encode(sys),
                    encode(name)
                );
                match get_bytes(&client, &url).await {
                    Ok(Some(b)) => {
                        take(kind, "libretro", &b, &mut want, &mut result);
                        break;
                    }
                    Ok(None) => {}
                    Err(e) => {
                        result.errors.push(format!("libretro: {e}"));
                        break;
                    }
                }
            }
        }
    }

    // 3) IGDB (capa, print e artwork como fanart; busca pelo nome)
    if let Some(login) = req.igdb_login().filter(|_| req.uses("igdb")) {
        let need_meta = want_meta
            && meta
                .as_ref()
                .is_none_or(|(m, _)| m.desc.is_none() || m.year.is_none() || m.genre.is_none());
        if need_meta
            || want
                .iter()
                .any(|k| k == "cover" || k == "screenshot" || k == "fanart")
        {
            let picked = req.pick_of("igdb").is_some();
            let found = match req.pick_of("igdb") {
                Some(p) => Ok(Some(p.clone())),
                None => crate::sources::igdb_search(
                    &client,
                    login,
                    &req.system,
                    req.query().unwrap_or(&req.title),
                )
                .await
                .map(|c| c.into_iter().next()),
            };
            match found.map(|c| c.map(|c| (c.name, c.medias, c.meta)).unwrap_or_default()) {
                Ok((name, urls, m)) => {
                    let doubt = !picked && !name.is_empty() && doubtful(&name, &req.title);
                    let before = result.got.len();
                    if m.is_some() && doubt && want_meta {
                        result.unsure.push(format!("IGDB: {name}"));
                    }
                    merge_meta(&mut meta, m, "IGDB");
                    for (kind, url) in urls {
                        if !want.contains(&kind) {
                            continue;
                        }
                        match get_bytes(&client, &url).await {
                            Ok(Some(b)) => take(&kind, "IGDB", &b, &mut want, &mut result),
                            Ok(None) => {}
                            Err(e) => result.errors.push(format!("IGDB: {e}")),
                        }
                    }
                    let tag = format!("IGDB: {name}");
                    if doubt && result.got.len() > before && !result.unsure.contains(&tag) {
                        result.unsure.push(tag);
                    }
                }
                Err(e) => result.errors.push(e),
            }
        }
    }

    // 4) SteamGridDB (fanart e logo; capa só quando a pessoa escolhe esta fonte)
    let only = req.source == "steamgriddb";
    let rest: Vec<&str> = want
        .iter()
        .map(String::as_str)
        .filter(|k| *k == "fanart" || *k == "marquee" || (only && *k == "cover"))
        .collect();
    if !req.steamgriddb_key.is_empty() && !rest.is_empty() && req.uses("steamgriddb") {
        let title = req.query().unwrap_or(&req.title);
        let pick = req
            .pick
            .as_ref()
            .filter(|p| p.source == "steamgriddb")
            .map(|p| p.id.as_str());
        match steamgriddb(&client, title, pick, &req.steamgriddb_key, &rest).await {
            Ok((name, urls)) => {
                if let Some(n) = name.filter(|n| doubtful(n, &req.title) && !urls.is_empty()) {
                    result.unsure.push(format!("SteamGridDB: {n}"));
                }
                for (kind, url) in urls {
                    match get_bytes(&client, &url).await {
                        Ok(Some(b)) => take(&kind, "SteamGridDB", &b, &mut want, &mut result),
                        Ok(None) => {}
                        Err(e) => result.errors.push(format!("SteamGridDB: {e}")),
                    }
                }
            }
            Err(e) => result.errors.push(e),
        }
    }

    if want_meta {
        match meta {
            Some((m, source)) => match save_meta(dir, &req.system, &req.stem, &m) {
                Ok(()) => result.got.push(format!("meta: {source}")),
                Err(e) => result.errors.push(e),
            },
            None => want.push("meta".into()),
        }
    }
    result.missed = want;
    result
}

/// Busca por nome, para a pessoa escolher o jogo certo na lista. No automático, tenta
/// RetroAchievements, IGDB e SteamGridDB, nessa ordem, até uma delas achar algo.
pub async fn search(req: ScrapeRequest) -> SearchResult {
    let mut out = SearchResult::default();
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Iserlohn")
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            out.errors.push(e.to_string());
            return out;
        }
    };
    let query = req.query().unwrap_or(&req.title).to_string();

    if out.candidates.is_empty() && !req.ra_key.is_empty() && req.uses("retroachievements") {
        match crate::sources::ra_search(&client, &req.ra_key, &req.system, &query, &req.cache).await
        {
            Ok(c) => out.candidates = c,
            Err(e) => out.errors.push(e),
        }
    }

    if out.candidates.is_empty() && req.uses("igdb") {
        if let Some(login) = req.igdb_login() {
            match crate::sources::igdb_search(&client, login, &req.system, &query).await {
                Ok(c) => out.candidates = c,
                Err(e) => out.errors.push(e),
            }
        }
    }

    if out.candidates.is_empty() && !req.steamgriddb_key.is_empty() && req.uses("steamgriddb") {
        match steamgriddb_search(&client, &query, &req.steamgriddb_key).await {
            Ok(games) => {
                for (i, g) in games.iter().take(10).enumerate() {
                    let Some(id) = g["id"].as_u64() else { continue };
                    // Miniatura só dos primeiros, para não gastar pedidos.
                    let thumb =
                        if i < 6 {
                            let resp = client
                                .get(format!("{SGDB}/grids/game/{id}?dimensions=600x900"))
                                .bearer_auth(&req.steamgriddb_key)
                                .send()
                                .await;
                            match resp {
                                Ok(r) => r.json::<serde_json::Value>().await.ok().and_then(|j| {
                                    j["data"][0]["thumb"].as_str().map(str::to_string)
                                }),
                                Err(_) => None,
                            }
                        } else {
                            None
                        };
                    out.candidates.push(Candidate {
                        source: "steamgriddb".into(),
                        id: id.to_string(),
                        name: g["name"].as_str().unwrap_or("").to_string(),
                        year: g["release_date"]
                            .as_i64()
                            .map(|t| (1970 + t / 31_556_952).to_string()),
                        platform: None,
                        thumb,
                        medias: Vec::new(),
                        meta: None,
                    });
                }
            }
            Err(e) => out.errors.push(e),
        }
    }
    out
}

/// Uma capa que dá para usar no jogo, de alguma fonte.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CoverOption {
    pub source: String,
    /// O que diferencia esta capa: nome do jogo na fonte, estilo.
    pub label: String,
    /// Nome do jogo nesta fonte: ao escolher a capa, vira o nome do jogo.
    pub name: Option<String>,
    pub url: String,
    /// Miniatura, quando a fonte tem uma menor.
    pub thumb: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub struct CoverOptions {
    pub options: Vec<CoverOption>,
    pub errors: Vec<String>,
}

/// As capas que as fontes têm para o jogo, para escolher numa grade. Não baixa nada.
pub async fn cover_options(req: ScrapeRequest) -> CoverOptions {
    let mut res = CoverOptions::default();
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Iserlohn")
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            res.errors.push(e.to_string());
            return res;
        }
    };
    let title = req.query().unwrap_or(&req.title).to_string();

    if !req.ra_key.is_empty() {
        let name = req.query().unwrap_or(&req.stem);
        match crate::sources::retroachievements(
            &client,
            &req.ra_key,
            &req.system,
            Path::new(&req.rom_path),
            name,
            None,
            &req.cache,
        )
        .await
        {
            Ok((title, urls)) => {
                res.options
                    .extend(
                        urls.into_iter()
                            .filter(|(k, _)| k == "cover")
                            .map(|(_, url)| CoverOption {
                                source: "retroachievements".into(),
                                label: title.clone().unwrap_or_else(|| "RetroAchievements".into()),
                                name: title.clone(),
                                url,
                                thumb: None,
                            }),
                    )
            }
            Err(e) => res.errors.push(e),
        }
    }

    if let Some(sys) = libretro_system(&req.system) {
        let base = req.query().unwrap_or(&req.stem);
        for name in [
            libretro_name(base),
            libretro_name(&format!("{base} (Disc 1)")),
        ] {
            let url = format!(
                "https://thumbnails.libretro.com/{}/Named_Boxarts/{}.png",
                encode(sys),
                encode(&name)
            );
            match client.head(&url).send().await {
                Ok(r) if r.status().is_success() => {
                    res.options.push(CoverOption {
                        source: "libretro".into(),
                        label: name,
                        // O nome do libretro é o do arquivo (No-Intro/Redump), não o oficial.
                        name: None,
                        url,
                        thumb: None,
                    });
                    break;
                }
                Ok(_) => {}
                Err(e) => {
                    res.errors.push(format!("libretro: {e}"));
                    break;
                }
            }
        }
    }

    if let Some(login) = req.igdb_login() {
        match crate::sources::igdb_search(&client, login, &req.system, &title).await {
            Ok(found) => {
                for c in found.into_iter().take(4) {
                    if let Some((_, url)) = c.medias.iter().find(|(k, _)| k == "cover") {
                        res.options.push(CoverOption {
                            source: "igdb".into(),
                            label: c.name.clone(),
                            name: Some(c.name.clone()).filter(|n| !n.is_empty()),
                            url: url.clone(),
                            thumb: c.thumb.clone(),
                        });
                    }
                }
            }
            Err(e) => res.errors.push(e),
        }
    }

    if !req.steamgriddb_key.is_empty() {
        match steamgriddb_search(&client, &title, &req.steamgriddb_key).await {
            Ok(games) => {
                if let Some(g) = games.first().filter(|g| g["id"].as_u64().is_some()) {
                    let name = g["name"].as_str().unwrap_or("SteamGridDB").to_string();
                    let id = g["id"].as_u64().unwrap_or_default();
                    let url = format!("{SGDB}/grids/game/{id}?dimensions=600x900");
                    match client
                        .get(url)
                        .bearer_auth(&req.steamgriddb_key)
                        .send()
                        .await
                    {
                        Ok(r) => {
                            let json: serde_json::Value = r.json().await.unwrap_or_default();
                            for grid in json["data"].as_array().into_iter().flatten().take(8) {
                                if let Some(u) = grid["url"].as_str() {
                                    res.options.push(CoverOption {
                                        source: "steamgriddb".into(),
                                        label: name.clone(),
                                        name: Some(name.clone()),
                                        url: u.to_string(),
                                        thumb: grid["thumb"].as_str().map(str::to_string),
                                    });
                                }
                            }
                        }
                        Err(e) => res.errors.push(format!("SteamGridDB: {e}")),
                    }
                }
            }
            Err(e) => res.errors.push(e),
        }
    }
    res
}

/// Baixa a capa escolhida na grade e troca a do jogo. Com `name`, o nome do jogo nessa fonte
/// passa a ser o nome dele no app (o resto dos dados guardados fica como está).
pub async fn set_cover(
    dir: &Path,
    system: &str,
    stem: &str,
    url: &str,
    name: Option<&str>,
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("Iserlohn")
        .build()
        .map_err(|e| e.to_string())?;
    let bytes = get_bytes(&client, url)
        .await?
        .ok_or("a capa não está mais lá")?;
    let path = save(dir, system, "cover", stem, &bytes)?;
    if let Some(name) = name.map(str::trim).filter(|n| !n.is_empty()) {
        set_name(dir, system, stem, name)?;
    }
    Ok(path.to_string_lossy().into_owned())
}

/// Troca só o nome nos dados guardados do jogo (`<sistema>/meta/<nome>.json`).
fn set_name(dir: &Path, system: &str, stem: &str, name: &str) -> Result<(), String> {
    let file = dir.join(system).join("meta").join(format!("{stem}.json"));
    let mut meta: Meta = std::fs::read(&file)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    meta.name = Some(name.to_string());
    save_meta(dir, system, stem, &meta)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trocar_o_nome_mantem_os_outros_dados() {
        let tmp = std::env::temp_dir().join(format!("isl-nome-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let m = Meta {
            name: Some("Xenosaga Episode 2".into()),
            desc: Some("RPG".into()),
            ..Default::default()
        };
        super::save_meta(&tmp, "ps2", "Xenosaga 2", &m).unwrap();
        super::set_name(&tmp, "ps2", "Xenosaga 2", "Xenosaga Episode II").unwrap();
        let back: Meta =
            serde_json::from_slice(&std::fs::read(tmp.join("ps2/meta/Xenosaga 2.json")).unwrap())
                .unwrap();
        assert_eq!(back.name.as_deref(), Some("Xenosaga Episode II"));
        assert_eq!(back.desc.as_deref(), Some("RPG"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn nome_no_padrao_do_libretro() {
        assert_eq!(libretro_name("Ys I & II (Japan)"), "Ys I _ II (Japan)");
        assert_eq!(
            libretro_name("Chrono Trigger (USA)"),
            "Chrono Trigger (USA)"
        );
        assert_eq!(
            encode("Chrono Trigger (USA)"),
            "Chrono%20Trigger%20%28USA%29"
        );
    }

    #[test]
    fn grava_com_a_extensao_certa_e_troca_a_antiga() {
        let tmp = std::env::temp_dir().join(format!("iserlohn-scrape-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let png = [0x89, b'P', b'N', b'G', 0, 0, 0, 0];
        let jpg = [0xFF, 0xD8, 0xFF, 0xE0];
        save(&tmp, "snes", "cover", "Jogo (USA)", &png).unwrap();
        let p = save(&tmp, "snes", "cover", "Jogo (USA)", &jpg).unwrap();
        assert!(p.ends_with("snes/covers/Jogo (USA).jpg"));
        assert!(!tmp.join("snes/covers/Jogo (USA).png").exists());
        assert!(save(&tmp, "snes", "cover", "x", b"<html>").is_err());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
