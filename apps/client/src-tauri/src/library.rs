//! Biblioteca local: varre a pasta de ROMs (uma subpasta por sistema, nomes do ES-DE)
//! e liga cada jogo às mídias que o ES-DE já baixou.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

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
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    /// Caminho completo, usado para abrir o jogo e como id.
    pub path: String,
    /// Nome do arquivo sem extensão, como o ES-DE usa nas mídias.
    pub stem: String,
    pub media: Media,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemGames {
    pub id: String,
    pub games: Vec<Game>,
}

const MEDIA_EXT: &[&str] = &["png", "jpg", "jpeg", "webp"];

/// Mapa "nome sem extensão" -> caminho, para uma pasta de mídia (por exemplo `snes/covers`).
fn media_index(dir: &Path) -> HashMap<String, String> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return HashMap::new();
    };
    rd.filter_map(|e| e.ok())
        .filter_map(|e| {
            let p = e.path();
            let ext = p.extension()?.to_str()?.to_lowercase();
            if !MEDIA_EXT.contains(&ext.as_str()) {
                return None;
            }
            Some((p.file_stem()?.to_string_lossy().into_owned(), p.to_string_lossy().into_owned()))
        })
        .collect()
}

/// Arquivos citados dentro dos `.m3u` (os discos), para não aparecerem como jogos separados.
fn m3u_members(dir: &Path, m3us: &[String]) -> HashSet<String> {
    let mut out = HashSet::new();
    for m in m3us {
        let Ok(text) = std::fs::read_to_string(dir.join(m)) else { continue };
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            // Pode vir com subpasta ("discos/jogo (Disc 1).chd"): guardamos o nome e o caminho.
            out.insert(line.to_lowercase());
            if let Some(name) = Path::new(line).file_name() {
                out.insert(name.to_string_lossy().to_lowercase());
            }
        }
    }
    out
}

fn scan_system(roms: &Path, media: &Path, spec: &SystemSpec) -> SystemGames {
    let dir = roms.join(&spec.id);
    let exts: HashSet<String> = spec.extensions.iter().map(|e| e.to_lowercase()).collect();

    let mut files: Vec<String> = std::fs::read_dir(&dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| !n.starts_with('.'))
                .filter(|n| {
                    Path::new(n)
                        .extension()
                        .is_some_and(|x| exts.contains(&x.to_string_lossy().to_lowercase()))
                })
                .collect()
        })
        .unwrap_or_default();
    files.sort_by_key(|n| n.to_lowercase());

    let m3us: Vec<String> = files.iter().filter(|n| n.to_lowercase().ends_with(".m3u")).cloned().collect();
    let members = m3u_members(&dir, &m3us);

    // Um `.cue` com o mesmo nome de um `.chd` ou dois formatos do mesmo jogo: fica o primeiro.
    let mut seen_stems = HashSet::new();

    let mdir = media.join(&spec.id);
    let covers = media_index(&mdir.join("covers"));
    let fanart = media_index(&mdir.join("fanart"));
    let shots = media_index(&mdir.join("screenshots"));
    let marquees = media_index(&mdir.join("marquees"));
    let titles = media_index(&mdir.join("titlescreens"));

    let mut games = Vec::new();
    for name in files {
        if members.contains(&name.to_lowercase()) {
            continue;
        }
        let path = dir.join(&name);
        let stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        if !seen_stems.insert(stem.to_lowercase()) {
            continue;
        }
        let media = Media {
            cover: covers.get(&stem).cloned(),
            fanart: fanart.get(&stem).cloned(),
            screenshot: shots.get(&stem).cloned(),
            marquee: marquees.get(&stem).cloned(),
            titlescreen: titles.get(&stem).cloned(),
        };
        games.push(Game { path: path.to_string_lossy().into_owned(), stem, media });
    }
    SystemGames { id: spec.id.clone(), games }
}

/// Varre cada sistema pedido. Pastas que não existem voltam com a lista vazia.
pub fn scan(roms_dir: &str, media_dir: &str, systems: &[SystemSpec]) -> Result<Vec<SystemGames>, String> {
    let roms = Path::new(roms_dir);
    if !roms.is_dir() {
        return Err(format!("não achei a pasta de ROMs {roms_dir}"));
    }
    let media = Path::new(media_dir);
    Ok(systems.iter().map(|s| scan_system(roms, media, s)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn junta_discos_e_midias() {
        let tmp = std::env::temp_dir().join(format!("iserlohn-lib-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let roms = tmp.join("games/psx");
        let media = tmp.join("media/psx/covers");
        fs::create_dir_all(&roms).unwrap();
        fs::create_dir_all(&media).unwrap();
        fs::write(roms.join("Jogo (USA).m3u"), "Jogo (USA) (Disc 1).chd\nJogo (USA) (Disc 2).chd\n").unwrap();
        fs::write(roms.join("Jogo (USA) (Disc 1).chd"), "").unwrap();
        fs::write(roms.join("Jogo (USA) (Disc 2).chd"), "").unwrap();
        fs::write(roms.join("Outro.cue"), "").unwrap();
        fs::write(roms.join("Outro.bin"), "").unwrap();
        fs::write(roms.join("leia.txt"), "").unwrap();
        fs::write(media.join("Jogo (USA).png"), "").unwrap();

        let spec = SystemSpec { id: "psx".into(), extensions: vec!["m3u".into(), "chd".into(), "cue".into()] };
        let out = scan(tmp.join("games").to_str().unwrap(), tmp.join("media").to_str().unwrap(), &[spec]).unwrap();
        let names: Vec<_> = out[0].games.iter().map(|g| g.stem.as_str()).collect();
        assert_eq!(names, ["Jogo (USA)", "Outro"]);
        assert!(out[0].games[0].media.cover.is_some());
        assert!(out[0].games[1].media.cover.is_none());
        let _ = fs::remove_dir_all(&tmp);
    }
}
