//! Biblioteca local: varre a pasta de ROMs (uma subpasta por sistema, nomes do ES-DE)
//! e liga cada jogo às mídias que o ES-DE já baixou.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use iserlohn_core::models::rom_name;
use std::path::{Path, PathBuf};

/// O que o app pede para cada sistema: a pasta e as extensões que contam como jogo.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSpec {
    pub id: String,
    pub extensions: Vec<String>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub cover: Option<String>,
    pub fanart: Option<String>,
    pub screenshot: Option<String>,
    pub marquee: Option<String>,
    pub titlescreen: Option<String>,
    pub video: Option<String>,
    /// Materiais extras: manual, artes da caixa e o que estiver em `<mídias>/<sistema>/extras/<jogo>/`.
    pub extras: Vec<Extra>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Extra {
    pub path: String,
    /// "image" ou "pdf".
    pub kind: &'static str,
    pub label: String,
}

/// Dados do jogo: os que o ES-DE guardou no `gamelist.xml` ao raspar e, no que faltar,
/// os que o scraper próprio baixou (RetroAchievements e IGDB, em `<artes do app>/<sistema>/meta`).
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct Meta {
    pub name: Option<String>,
    pub desc: Option<String>,
    pub year: Option<String>,
    pub genre: Option<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    pub players: Option<String>,
    /// De 0 a 1, como o ES-DE grava.
    pub rating: Option<f32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    /// Caminho completo, usado para abrir o jogo e como id.
    pub path: String,
    /// Nome do arquivo sem extensão, como o ES-DE usa nas mídias.
    pub stem: String,
    pub media: Media,
    pub meta: Option<Meta>,
    /// Jogo de vários discos sem `.m3u`: todos os discos, em ordem. `path` é o primeiro.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub discs: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemGames {
    pub id: String,
    pub games: Vec<Game>,
}

const IMAGE_EXT: &[&str] = &["png", "jpg", "jpeg", "webp"];
const VIDEO_EXT: &[&str] = &["mp4", "webm", "mkv"];
const PDF_EXT: &[&str] = &["pdf"];

/// Pastas do ES-DE que viram extras, com o nome que aparece no app.
const EXTRA_DIRS: &[(&str, &str)] = &[
    ("manuals", "Manual"),
    ("backcovers", "Verso da caixa"),
    ("3dboxes", "Caixa 3D"),
    ("physicalmedia", "Mídia física"),
    ("miximages", "Montagem"),
];

fn kind_of(p: &Path) -> Option<&'static str> {
    let ext = p.extension()?.to_str()?.to_lowercase();
    if IMAGE_EXT.contains(&ext.as_str()) {
        Some("image")
    } else if PDF_EXT.contains(&ext.as_str()) {
        Some("pdf")
    } else {
        None
    }
}

/// Arquivos soltos em `<mídias>/<sistema>/extras/<jogo>/` (guias, livros, artes), em ordem alfabética.
fn custom_extras(dir: &Path) -> Vec<Extra> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<Extra> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let p = e.path();
            let kind = kind_of(&p)?;
            let label = p.file_stem()?.to_string_lossy().into_owned();
            Some(Extra {
                path: p.to_string_lossy().into_owned(),
                kind,
                label,
            })
        })
        .collect();
    out.sort_by_key(|x| x.label.to_lowercase());
    out
}

/// Lê `gamelist.xml` e devolve os dados por nome de arquivo da ROM (em minúsculas).
fn read_gamelist(file: &Path) -> HashMap<String, Meta> {
    let Ok(text) = std::fs::read_to_string(file) else {
        return HashMap::new();
    };
    parse_gamelist(&text)
}

pub fn parse_gamelist(text: &str) -> HashMap<String, Meta> {
    let mut out = HashMap::new();
    // Com um emulador alternativo, o ES-DE grava `<alternativeEmulator>` ao lado de `<gameList>`:
    // dois elementos na raiz, que não é XML válido. Lê só a lista.
    let list = match (text.find("<gameList"), text.rfind("</gameList>")) {
        (Some(a), Some(b)) if a < b => &text[a..b + "</gameList>".len()],
        _ => text,
    };
    let Ok(doc) = roxmltree::Document::parse(list) else {
        return out;
    };
    for game in doc.descendants().filter(|n| n.has_tag_name("game")) {
        let field = |tag: &str| {
            game.children()
                .find(|c| c.has_tag_name(tag))
                .and_then(|c| c.text())
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
        };
        let Some(path) = field("path") else { continue };
        let Some(file) = Path::new(&path).file_name() else {
            continue;
        };
        let meta = Meta {
            name: field("name"),
            desc: field("desc"),
            // "19950311T000000" -> "1995"
            year: field("releasedate").map(|d| d.chars().take(4).collect()),
            genre: field("genre"),
            developer: field("developer"),
            publisher: field("publisher"),
            players: field("players"),
            rating: field("rating").and_then(|r| r.parse().ok()),
        };
        out.insert(file.to_string_lossy().to_lowercase(), meta);
    }
    out
}

impl Meta {
    /// Completa o que falta com os dados de `other`.
    pub fn fill(&mut self, other: &Meta) {
        fn take<T: Clone>(a: &mut Option<T>, b: &Option<T>) {
            if a.is_none() {
                a.clone_from(b);
            }
        }
        take(&mut self.name, &other.name);
        take(&mut self.desc, &other.desc);
        take(&mut self.year, &other.year);
        take(&mut self.genre, &other.genre);
        take(&mut self.developer, &other.developer);
        take(&mut self.publisher, &other.publisher);
        take(&mut self.players, &other.players);
        take(&mut self.rating, &other.rating);
    }
}

/// Dados que o scraper próprio baixou: `<pasta>/<nome do jogo>.json` -> Meta.
fn own_meta(dir: &Path) -> HashMap<String, Meta> {
    index_with(dir, &["json"])
        .into_iter()
        .filter_map(|(stem, path)| {
            let m = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
            Some((stem, m))
        })
        .collect()
}

/// Mapa "nome sem extensão" -> caminho, para uma pasta de mídia (por exemplo `snes/covers`).
fn media_index(dir: &Path) -> HashMap<String, String> {
    index_with(dir, IMAGE_EXT)
}

fn index_with(dir: &Path, exts: &[&str]) -> HashMap<String, String> {
    index_and_dirs(dir, exts).0
}

/// O mesmo mapa e os nomes das subpastas (em minúsculas), numa leitura só.
fn index_and_dirs(dir: &Path, exts: &[&str]) -> (HashMap<String, String>, HashSet<String>) {
    let (mut files, mut dirs) = (HashMap::new(), HashSet::new());
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        // O tipo vem da listagem: não abre arquivo por arquivo no cartão.
        if e.file_type().is_ok_and(|t| t.is_dir()) {
            dirs.insert(e.file_name().to_string_lossy().to_lowercase());
        }
        let known = p.extension().is_some_and(|x| exts.contains(&x.to_string_lossy().to_lowercase().as_str()));
        if let (true, Some(stem)) = (known, p.file_stem()) {
            files.insert(stem.to_string_lossy().into_owned(), p.to_string_lossy().into_owned());
        }
    }
    (files, dirs)
}

/// Até onde procurar jogos dentro da pasta do sistema (`psx/RPG/Jogo (USA)/Jogo (USA).cue`).
const MAX_DEPTH: usize = 3;

/// Pastas que não têm jogos: BIOS, atualizações, artes, saves e o que os emuladores guardam junto.
fn skip_dir(name: &str) -> bool {
    let n = name.to_lowercase();
    n.starts_with('.')
        || n.contains("update")
        || n.contains("dlc")
        || matches!(
            n.as_str(),
            "bios" | "system" | "firmware" | "keys" | "mods" | "cheats" | "patches" | "textures" | "shaders" | "saves"
                | "savedata" | "savefiles" | "states" | "savestates" | "memcards" | "media" | "images" | "covers"
                | "videos" | "manuals" | "screenshots" | "downloaded_media"
        )
}

/// Os jogos da pasta do sistema e das subpastas, pelo caminho a partir dela. Os da própria pasta
/// vêm primeiro. Como no ES-DE, uma pasta com `noload.txt` fica de fora.
fn rom_files(dir: &Path, exts: &HashSet<String>) -> Vec<PathBuf> {
    fn walk(base: &Path, rel: &Path, depth: usize, exts: &HashSet<String>, out: &mut Vec<PathBuf>) {
        let Ok(rd) = std::fs::read_dir(base.join(rel)) else {
            return;
        };
        let (mut files, mut dirs) = (Vec::new(), Vec::new());
        for e in rd.filter_map(|e| e.ok()) {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.eq_ignore_ascii_case("noload.txt") && depth > 0 {
                return;
            }
            // `file_type` vem da listagem: não abre arquivo por arquivo no cartão.
            if e.file_type().is_ok_and(|t| t.is_dir()) {
                if !skip_dir(&name) {
                    dirs.push(name);
                }
            } else if !name.starts_with('.')
                && Path::new(&name)
                    .extension()
                    .is_some_and(|x| exts.contains(&x.to_string_lossy().to_lowercase()))
            {
                files.push(name);
            }
        }
        files.sort_by_key(|n| n.to_lowercase());
        dirs.sort_by_key(|n| n.to_lowercase());
        out.extend(files.into_iter().map(|n| rel.join(n)));
        if depth < MAX_DEPTH {
            for d in dirs {
                walk(base, &rel.join(d), depth + 1, exts, out);
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, Path::new(""), 0, exts, &mut out);
    out
}

/// Arquivos citados dentro dos `.m3u` (os discos), para não aparecerem como jogos separados: o
/// caminho a partir da pasta do sistema, em minúsculas.
fn m3u_members(dir: &Path, m3us: &[&PathBuf]) -> HashSet<String> {
    let mut out = HashSet::new();
    for m in m3us {
        let here = m.parent().unwrap_or(Path::new(""));
        let Ok(text) = std::fs::read_to_string(dir.join(m)) else {
            continue;
        };
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            // Pode vir com subpasta ("discos/jogo (Disc 1).chd", "./jogo.chd"): guardamos o caminho
            // e o nome ao lado do `.m3u`.
            let line = line.replace('\\', "/");
            let member = Path::new(line.trim_start_matches("./"));
            out.insert(here.join(member).to_string_lossy().to_lowercase());
            if let Some(name) = member.file_name() {
                out.insert(here.join(name).to_string_lossy().to_lowercase());
            }
        }
    }
    out
}

/// "Jogo (USA) (Disc 2)" -> ("Jogo (USA)", 2). Aceita Disc, Disk, Disco e CD, com ou sem parênteses
/// ou colchetes, com ou sem espaço antes do número, e "(Disc 1 of 2)": "Jogo Disc 1", "Jogo - CD2", "Jogo [Disc 1]".
pub fn disc_of(stem: &str) -> Option<(String, u32)> {
    // Só ASCII nos índices: com acentos a troca de caixa pode mudar o tamanho.
    let lower = stem.to_lowercase();
    if lower.len() != stem.len() {
        return None;
    }
    let bytes = lower.as_bytes();
    let mut found = None;
    for word in ["disco", "disc", "disk", "cd"] {
        let mut from = 0;
        while let Some(pos) = lower[from..].find(word) {
            let start = from + pos;
            from = start + word.len();
            // Precisa começar uma palavra: início, espaço, hífen, sublinhado ou abre parênteses/colchetes.
            if start > 0 && !matches!(bytes[start - 1], b' ' | b'-' | b'_' | b'(' | b'[') {
                continue;
            }
            let mut i = start + word.len();
            while i < bytes.len() && matches!(bytes[i], b' ' | b'_' | b'-') {
                i += 1;
            }
            let digits_start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            let Ok(n) = lower[digits_start..i].parse::<u32>() else {
                continue;
            };
            // " of 2" opcional.
            if lower[i..].starts_with(" of ") {
                let mut j = i + 4;
                while j < bytes.len() && bytes[j].is_ascii_digit() {
                    j += 1;
                }
                if j > i + 4 {
                    i = j;
                }
            }
            // O número tem que terminar a palavra.
            if i < bytes.len() && !matches!(bytes[i], b' ' | b')' | b']' | b'-' | b'_' | b'.') {
                continue;
            }
            let mut begin = start;
            let mut end = i;
            if begin > 0
                && matches!(bytes[begin - 1], b'(' | b'[')
                && end < bytes.len()
                && matches!(bytes[end], b')' | b']')
            {
                begin -= 1;
                end += 1;
            }
            // Tira o separador que sobrou antes ("Jogo - Disc 1" -> "Jogo").
            let head = stem[..begin].trim_end_matches([' ', '-', '_']);
            let tail = stem[end..].trim_start_matches([' ', '-', '_']);
            let base = if tail.is_empty() {
                head.to_string()
            } else {
                format!("{head} {tail}")
            };
            if !base.trim().is_empty() {
                found = Some((base.trim().to_string(), n));
                break;
            }
        }
        if found.is_some() {
            break;
        }
    }
    found
}

fn scan_system(roms: &Path, media: &Path, own: Option<&Path>, spec: &SystemSpec) -> SystemGames {
    // O ES-DE guarda o gamelist em ES-DE/gamelists/<sistema>, ao lado de downloaded_media.
    // Versões antigas deixavam na própria pasta de ROMs.
    let mut gamelist = media
        .parent()
        .map(|esde| read_gamelist(&esde.join("gamelists").join(&spec.id).join("gamelist.xml")))
        .unwrap_or_default();
    if gamelist.is_empty() {
        gamelist = read_gamelist(&roms.join(&spec.id).join("gamelist.xml"));
    }

    let dir = roms.join(&spec.id);
    let exts: HashSet<String> = spec.extensions.iter().map(|e| e.to_lowercase()).collect();

    let files = rom_files(&dir, &exts);
    let subdirs: BTreeSet<&Path> = files
        .iter()
        .filter_map(|f| f.parent())
        .filter(|p| !p.as_os_str().is_empty())
        .collect();

    let m3us: Vec<&PathBuf> = files
        .iter()
        .filter(|f| f.extension().is_some_and(|x| x.eq_ignore_ascii_case("m3u")))
        .collect();
    let members = m3u_members(&dir, &m3us);

    // Um `.cue` com o mesmo nome de um `.chd` ou dois formatos do mesmo jogo: fica o primeiro. Vale
    // também entre pastas: o save no servidor é pelo nome, e dois iguais dividiriam o mesmo.
    let mut seen_stems = HashSet::new();

    let mdir = media.join(&spec.id);
    // As artes do scraper próprio (memória do app) passam na frente das do ES-DE.
    let odir = own.map(|o| o.join(&spec.id));
    // O ES-DE repete nas artes as subpastas das ROMs (`covers/RPG/Jogo.png`).
    let esde = |sub: &str, exts: &[&str]| {
        let (mut idx, inside) = index_and_dirs(&mdir.join(sub), exts);
        // Só as subpastas que existem mesmo nas artes: com um jogo por pasta, tentar abrir todas em
        // cada tipo de arte eram milhares de idas ao cartão. (O Android não diferencia maiúsculas.)
        for d in subdirs.iter().filter(|d| {
            d.components().next().is_some_and(|c| inside.contains(&c.as_os_str().to_string_lossy().to_lowercase()))
        }) {
            for (stem, path) in index_with(&mdir.join(sub).join(d), exts) {
                idx.entry(stem).or_insert(path);
            }
        }
        idx
    };
    let art = |sub: &str| {
        let mut idx = esde(sub, IMAGE_EXT);
        if let Some(o) = &odir {
            idx.extend(media_index(&o.join(sub)));
        }
        idx
    };
    let covers = art("covers");
    let fanart = art("fanart");
    let shots = art("screenshots");
    let marquees = art("marquees");
    let titles = art("titlescreens");
    let videos = esde("videos", VIDEO_EXT);
    let scraped_meta = odir
        .as_ref()
        .map(|o| own_meta(&o.join("meta")))
        .unwrap_or_default();
    let extra_dirs: Vec<(&str, HashMap<String, String>)> = EXTRA_DIRS
        .iter()
        .map(|(dir, label)| {
            let exts: &[&str] = if *dir == "manuals" {
                PDF_EXT
            } else {
                IMAGE_EXT
            };
            (*label, esde(dir, exts))
        })
        .collect();

    // Os jogos que têm pasta de extras: sem isto, uma ida ao cartão por jogo, quase sempre à toa.
    let extras_dir = mdir.join("extras");
    let with_extras = index_and_dirs(&extras_dir, &[]).1;

    let mut games: Vec<Game> = Vec::new();
    // Discos soltos do mesmo jogo: nome sem o "(Disc N)" -> posição em `games` e número de cada disco.
    let mut groups: HashMap<String, (usize, Vec<(u32, String)>)> = HashMap::new();
    for rel in &files {
        if members.contains(&rel.to_string_lossy().to_lowercase()) {
            continue;
        }
        let path = dir.join(rel);
        let name = rel.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
        let file_stem = rom_name(&path);
        if !seen_stems.insert(file_stem.to_lowercase()) {
            continue;
        }
        let path_str = path.to_string_lossy().into_owned();
        let disc = disc_of(&file_stem);
        if let Some((base, n)) = &disc
            && let Some((_, discs)) = groups.get_mut(&base.to_lowercase()) {
                discs.push((*n, path_str));
                continue;
            }
        // O ES-DE costuma raspar a mídia com o nome do disco; tenta o nome do jogo e depois o do disco.
        let stem = disc
            .as_ref()
            .map(|(b, _)| b.clone())
            .unwrap_or_else(|| file_stem.clone());
        let pick =
            |idx: &HashMap<String, String>| idx.get(&stem).or_else(|| idx.get(&file_stem)).cloned();
        let media = Media {
            cover: pick(&covers),
            fanart: pick(&fanart),
            screenshot: pick(&shots),
            marquee: pick(&marquees),
            titlescreen: pick(&titles),
            video: pick(&videos),
            extras: extra_dirs
                .iter()
                .filter_map(|(label, idx)| {
                    let p = pick(idx)?;
                    let kind = kind_of(Path::new(&p))?;
                    Some(Extra {
                        path: p,
                        kind,
                        label: label.to_string(),
                    })
                })
                .chain(
                    with_extras
                        .contains(&stem.to_lowercase())
                        .then(|| custom_extras(&extras_dir.join(&stem)))
                        .into_iter()
                        .flatten(),
                )
                .collect(),
        };
        let meta = match (
            gamelist.get(&name),
            pick_meta(&scraped_meta, &stem, &file_stem),
        ) {
            (Some(g), Some(o)) => {
                let mut m = g.clone();
                m.fill(o);
                // O nome do scraper é o oficial ("Xenosaga Episode II: Jenseits von Gut und Böse");
                // o do gamelist costuma ser o do arquivo.
                if o.name.is_some() {
                    m.name.clone_from(&o.name);
                }
                Some(m)
            }
            (g, o) => g.or(o).cloned(),
        };
        if let Some((base, n)) = disc {
            groups.insert(
                base.to_lowercase(),
                (games.len(), vec![(n, path_str.clone())]),
            );
        }
        games.push(Game {
            path: path_str,
            stem,
            media,
            meta,
            discs: Vec::new(),
        });
    }
    for (idx, mut discs) in groups.into_values() {
        if discs.len() < 2 {
            continue;
        }
        discs.sort();
        let g = &mut games[idx];
        g.path = discs[0].1.clone();
        g.discs = discs.into_iter().map(|(_, p)| p).collect();
    }
    SystemGames {
        id: spec.id.clone(),
        games,
    }
}

fn pick_meta<'a>(idx: &'a HashMap<String, Meta>, stem: &str, file_stem: &str) -> Option<&'a Meta> {
    idx.get(stem).or_else(|| idx.get(file_stem))
}

const SCAN_THREADS: usize = 4;

/// Varre cada sistema pedido. Pastas que não existem voltam com a lista vazia.
pub fn scan(
    roms_dir: &str,
    media_dir: &str,
    own_media: Option<&Path>,
    systems: &[SystemSpec],
) -> Result<Vec<SystemGames>, String> {
    let roms = Path::new(roms_dir);
    if !roms.is_dir() {
        return Err(format!("não achei a pasta de ROMs {roms_dir}"));
    }
    let media = Path::new(media_dir);
    // Quase todo o tempo é espera pelo cartão: quatro sistemas por vez, na ordem pedida.
    let next = std::sync::atomic::AtomicUsize::new(0);
    let slots: Vec<std::sync::OnceLock<SystemGames>> = systems.iter().map(|_| Default::default()).collect();
    std::thread::scope(|t| {
        for _ in 0..SCAN_THREADS.min(systems.len()) {
            t.spawn(|| {
                while let Some((i, s)) = systems.iter().enumerate().nth(next.fetch_add(1, std::sync::atomic::Ordering::Relaxed)) {
                    let _ = slots[i].set(scan_system(roms, media, own_media, s));
                }
            });
        }
    });
    slots.into_iter().map(|s| s.into_inner().ok_or_else(|| "a leitura parou no meio".to_string())).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn gamelist_com_emulador_alternativo() {
        // Com um emulador alternativo escolhido no ES-DE, o arquivo tem dois elementos na raiz.
        let xml = "<?xml version=\"1.0\"?>\n<alternativeEmulator>\n\t<label>DuckStation (Standalone)</label>\n</alternativeEmulator>\n<gameList>\n\t<game>\n\t\t<path>./Jogo.chd</path>\n\t\t<name>Jogo</name>\n\t</game>\n</gameList>\n";
        assert_eq!(parse_gamelist(xml)["jogo.chd"].name.as_deref(), Some("Jogo"));
    }

    #[test]
    fn jogos_em_subpastas() {
        let tmp = std::env::temp_dir().join(format!("iserlohn-sub-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let touch = |p: &str, text: &str| {
            let f = tmp.join(p);
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(f, text).unwrap();
        };
        touch("games/psx/Solto.chd", "");
        touch("games/psx/RPG/Jogo/Jogo.cue", "");
        touch("games/psx/RPG/Jogo/Jogo.bin", "");
        // Como o ES-DE: a pasta "Multi.m3u" com o arquivo e os discos dentro.
        touch("games/psx/Multi.m3u/Multi.m3u", "./Multi (Disc 1).chd\nMulti (Disc 2).chd\n");
        touch("games/psx/Multi.m3u/Multi (Disc 1).chd", "");
        touch("games/psx/Multi.m3u/Multi (Disc 2).chd", "");
        touch("games/psx/Duplo (Disc 1)/Duplo (Disc 1).cue", "");
        touch("games/psx/Duplo (Disc 2)/Duplo (Disc 2).cue", "");
        touch("games/psx/Shenmue/disc.cue", "");
        // Ficam de fora: pasta de atualizações, a que tem noload.txt, oculta, funda demais e repetido.
        touch("games/psx/Updates/Patch.chd", "");
        touch("games/psx/Guardados/noload.txt", "");
        touch("games/psx/Guardados/Velho.chd", "");
        touch("games/psx/.lixo/Oculto.chd", "");
        touch("games/psx/a/b/c/d/Fundo.chd", "");
        touch("games/psx/Copia/Solto.chd", "");
        touch("media/psx/covers/RPG/Jogo/Jogo.png", "");
        let spec = SystemSpec { id: "psx".into(), extensions: vec!["m3u".into(), "chd".into(), "cue".into()] };
        let out = scan(tmp.join("games").to_str().unwrap(), tmp.join("media").to_str().unwrap(), None, &[spec]).unwrap();
        let names: Vec<_> = out[0].games.iter().map(|g| g.stem.as_str()).collect();
        assert_eq!(names, ["Solto", "Duplo", "Multi", "Jogo", "Shenmue"]);
        assert_eq!(out[0].games[1].discs.len(), 2);
        assert!(out[0].games[3].media.cover.is_some());
        fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn junta_discos_e_midias() {
        let tmp = std::env::temp_dir().join(format!("iserlohn-lib-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let roms = tmp.join("games/psx");
        let media = tmp.join("media/psx/covers");
        fs::create_dir_all(&roms).unwrap();
        fs::create_dir_all(&media).unwrap();
        fs::write(
            roms.join("Jogo (USA).m3u"),
            "Jogo (USA) (Disc 1).chd\nJogo (USA) (Disc 2).chd\n",
        )
        .unwrap();
        fs::write(roms.join("Jogo (USA) (Disc 1).chd"), "").unwrap();
        fs::write(roms.join("Jogo (USA) (Disc 2).chd"), "").unwrap();
        fs::write(roms.join("Outro.cue"), "").unwrap();
        fs::write(roms.join("Outro.bin"), "").unwrap();
        fs::write(roms.join("leia.txt"), "").unwrap();
        fs::write(media.join("Jogo (USA).png"), "").unwrap();
        fs::create_dir_all(tmp.join("media/psx/manuals")).unwrap();
        fs::write(tmp.join("media/psx/manuals/Jogo (USA).pdf"), "").unwrap();
        fs::create_dir_all(tmp.join("media/psx/extras/Jogo (USA)")).unwrap();
        fs::write(tmp.join("media/psx/extras/Jogo (USA)/Guia.pdf"), "").unwrap();
        fs::write(tmp.join("media/psx/extras/Jogo (USA)/Arte.jpg"), "").unwrap();
        fs::write(tmp.join("media/psx/extras/Jogo (USA)/notas.txt"), "").unwrap();

        let spec = SystemSpec {
            id: "psx".into(),
            extensions: vec!["m3u".into(), "chd".into(), "cue".into()],
        };
        let out = scan(
            tmp.join("games").to_str().unwrap(),
            tmp.join("media").to_str().unwrap(),
            None,
            &[spec],
        )
        .unwrap();
        let names: Vec<_> = out[0].games.iter().map(|g| g.stem.as_str()).collect();
        assert_eq!(names, ["Jogo (USA)", "Outro"]);
        assert!(out[0].games[0].media.cover.is_some());
        assert!(out[0].games[1].media.cover.is_none());
        let extras: Vec<_> = out[0].games[0]
            .media
            .extras
            .iter()
            .map(|x| (x.label.as_str(), x.kind))
            .collect();
        assert_eq!(
            extras,
            [("Manual", "pdf"), ("Arte", "image"), ("Guia", "pdf")]
        );
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn junta_discos_soltos() {
        assert_eq!(
            disc_of("Jogo (USA) (Disc 2)"),
            Some(("Jogo (USA)".into(), 2))
        );
        assert_eq!(
            disc_of("Jogo (Disc 1 of 2) (En,Fr)"),
            Some(("Jogo (En,Fr)".into(), 1))
        );
        assert_eq!(disc_of("Jogo (CD 3)"), Some(("Jogo".into(), 3)));
        assert_eq!(disc_of("Discworld (USA)"), None);
        assert_eq!(
            disc_of("Shadow Hearts - Covenant Disc 2"),
            Some(("Shadow Hearts - Covenant".into(), 2))
        );
        assert_eq!(
            disc_of("Shadow Hearts Disc1"),
            Some(("Shadow Hearts".into(), 1))
        );
        assert_eq!(disc_of("Jogo - CD2 (USA)"), Some(("Jogo (USA)".into(), 2)));
        assert_eq!(disc_of("Jogo [Disc 1]"), Some(("Jogo".into(), 1)));
        assert_eq!(disc_of("Jogo (Disco 2)"), Some(("Jogo".into(), 2)));
        assert_eq!(disc_of("CD Man"), None);
        assert_eq!(disc_of("Disc 2"), None);

        let tmp = std::env::temp_dir().join(format!("iserlohn-discs-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let roms = tmp.join("games/ps2");
        fs::create_dir_all(&roms).unwrap();
        fs::create_dir_all(tmp.join("media/ps2/covers")).unwrap();
        fs::write(roms.join("Xenosaga II (USA) (Disc 2).chd"), "").unwrap();
        fs::write(roms.join("Xenosaga II (USA) (Disc 1).chd"), "").unwrap();
        fs::write(roms.join("Okami (USA).chd"), "").unwrap();
        fs::write(
            tmp.join("media/ps2/covers/Xenosaga II (USA) (Disc 1).png"),
            "",
        )
        .unwrap();
        let spec = SystemSpec {
            id: "ps2".into(),
            extensions: vec!["chd".into()],
        };
        let out = scan(
            tmp.join("games").to_str().unwrap(),
            tmp.join("media").to_str().unwrap(),
            None,
            &[spec],
        )
        .unwrap();
        let games = &out[0].games;
        assert_eq!(games.len(), 2);
        let x = games
            .iter()
            .find(|g| g.stem == "Xenosaga II (USA)")
            .unwrap();
        assert!(x.path.ends_with("(Disc 1).chd"));
        assert_eq!(x.discs.len(), 2);
        assert!(x.discs[1].ends_with("(Disc 2).chd"));
        assert!(x.media.cover.is_some());
        assert!(
            games
                .iter()
                .find(|g| g.stem == "Okami (USA)")
                .unwrap()
                .discs
                .is_empty()
        );
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn le_gamelist_do_esde() {
        let xml = r#"<?xml version="1.0"?>
<gameList>
  <game>
    <path>./Breath of Fire II (USA).sfc</path>
    <name>Breath of Fire II</name>
    <desc>Ryu parte numa jornada.</desc>
    <rating>0.8</rating>
    <releasedate>19941202T000000</releasedate>
    <developer>Capcom</developer>
    <genre>RPG</genre>
    <players>1</players>
  </game>
</gameList>"#;
        let m = parse_gamelist(xml);
        let g = &m["breath of fire ii (usa).sfc"];
        assert_eq!(g.year.as_deref(), Some("1994"));
        assert_eq!(g.developer.as_deref(), Some("Capcom"));
        assert_eq!(g.rating, Some(0.8));
    }

    #[test]
    fn dados_do_scraper_completam_o_gamelist() {
        let mut esde = Meta {
            desc: Some("Do ES-DE".into()),
            ..Default::default()
        };
        esde.fill(&Meta {
            desc: Some("Do IGDB".into()),
            year: Some("1995".into()),
            genre: Some("RPG".into()),
            ..Default::default()
        });
        assert_eq!(esde.desc.as_deref(), Some("Do ES-DE"));
        assert_eq!(esde.year.as_deref(), Some("1995"));
        assert_eq!(esde.genre.as_deref(), Some("RPG"));

        let tmp = std::env::temp_dir().join(format!("iserlohn-meta-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("roms/snes")).unwrap();
        fs::create_dir_all(tmp.join("own/snes/meta")).unwrap();
        fs::write(tmp.join("roms/snes/Jogo (USA).sfc"), "").unwrap();
        fs::write(
            tmp.join("own/snes/meta/Jogo (USA).json"),
            r#"{"desc":"Viagem no tempo.","year":"1995"}"#,
        )
        .unwrap();
        let own = tmp.join("own");
        let out = scan(
            tmp.join("roms").to_str().unwrap(),
            tmp.join("media").to_str().unwrap(),
            Some(&own),
            &[SystemSpec {
                id: "snes".into(),
                extensions: vec!["sfc".into()],
            }],
        )
        .unwrap();
        let m = out[0].games[0].meta.as_ref().unwrap();
        assert_eq!(m.desc.as_deref(), Some("Viagem no tempo."));
        assert_eq!(m.year.as_deref(), Some("1995"));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn artes_do_scraper_passam_na_frente_das_do_esde() {
        let tmp = std::env::temp_dir().join(format!("iserlohn-own-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("games/snes")).unwrap();
        fs::create_dir_all(tmp.join("esde/snes/covers")).unwrap();
        fs::create_dir_all(tmp.join("esde/snes/screenshots")).unwrap();
        fs::create_dir_all(tmp.join("own/snes/covers")).unwrap();
        fs::write(tmp.join("games/snes/Jogo (USA).sfc"), "").unwrap();
        fs::write(tmp.join("esde/snes/covers/Jogo (USA).png"), "").unwrap();
        fs::write(tmp.join("esde/snes/screenshots/Jogo (USA).png"), "").unwrap();
        fs::write(tmp.join("own/snes/covers/Jogo (USA).jpg"), "").unwrap();
        let spec = SystemSpec {
            id: "snes".into(),
            extensions: vec!["sfc".into()],
        };
        let own = tmp.join("own");
        let out = scan(
            tmp.join("games").to_str().unwrap(),
            tmp.join("esde").to_str().unwrap(),
            Some(&own),
            &[spec],
        )
        .unwrap();
        let media = &out[0].games[0].media;
        assert!(
            media
                .cover
                .as_deref()
                .unwrap()
                .ends_with("own/snes/covers/Jogo (USA).jpg")
        );
        assert!(
            media
                .screenshot
                .as_deref()
                .unwrap()
                .ends_with("esde/snes/screenshots/Jogo (USA).png")
        );
        let _ = fs::remove_dir_all(&tmp);
    }
}
