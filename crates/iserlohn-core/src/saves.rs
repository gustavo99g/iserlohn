use crate::hash::sha1_file;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Extensões de save in-game que o RetroArch costuma gravar.
const SAVE_EXTENSIONS: &[&str] = &["srm", "sav"];

/// Um save encontrado no disco.
#[derive(Debug, Clone, Serialize)]
pub struct FoundSave {
    pub path: PathBuf,
    pub size: u64,
    /// Milissegundos desde 1970 (fácil de usar no JavaScript).
    pub modified_ms: u64,
    pub sha1: String,
}

/// Procura o save de uma ROM nas pastas dadas e uma subpasta abaixo de cada uma.
/// Retorna do mais novo para o mais antigo.
pub fn find_saves(rom: &Path, dirs: &[PathBuf]) -> Vec<FoundSave> {
    let Some(stem) = rom.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };

    let mut found = Vec::new();
    for dir in dirs {
        scan_dir(dir, stem, &mut found);
        // Um nível abaixo: saves/<core>/
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                if entry.path().is_dir() {
                    scan_dir(&entry.path(), stem, &mut found);
                }
            }
        }
    }
    found.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    found
}

/// Procura os save states da ROM (`<jogo>.state`, `<jogo>.state1`..., `<jogo>.state.auto`)
/// nas pastas dadas e uma subpasta abaixo de cada uma. Retorna do mais novo para o mais antigo.
pub fn find_states(rom: &Path, dirs: &[PathBuf]) -> Vec<FoundSave> {
    let Some(stem) = rom.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for dir in dirs {
        scan_dir_with(dir, stem, is_state_of, &mut found);
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                if entry.path().is_dir() {
                    scan_dir_with(&entry.path(), stem, is_state_of, &mut found);
                }
            }
        }
    }
    found.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    found
}

/// `Jogo.state`, `Jogo.state3` e `Jogo.state.auto` (as miniaturas `.png` ficam de fora).
fn is_state_of(path: &Path, stem: &str) -> bool {
    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    let Some(rest) = name
        .strip_prefix(stem)
        .and_then(|r| r.strip_prefix(".state"))
    else {
        return false;
    };
    rest.is_empty() || rest == ".auto" || rest.chars().all(|c| c.is_ascii_digit())
}

fn scan_dir(dir: &Path, stem: &str, found: &mut Vec<FoundSave>) {
    scan_dir_with(dir, stem, is_save_of, found)
}

fn scan_dir_with(
    dir: &Path,
    stem: &str,
    matches: fn(&Path, &str) -> bool,
    found: &mut Vec<FoundSave>,
) {
    let Ok(entries) = fs::read_dir(dir) else {
        return; // pasta não existe ou sem permissão: só ignora
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !matches(&path, stem) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let Ok(sha1) = sha1_file(&path) else { continue };
        found.push(FoundSave {
            size: meta.len(),
            modified_ms: meta.modified().map(to_ms).unwrap_or(0),
            sha1,
            path,
        });
    }
}

fn is_save_of(path: &Path, stem: &str) -> bool {
    let same_stem = path.file_stem().and_then(|s| s.to_str()) == Some(stem);
    let ext_ok = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| SAVE_EXTENSIONS.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false);
    same_stem && ext_ok
}

fn to_ms(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acha_save_na_pasta_e_na_subpasta_do_core() {
        let dir = tempfile::tempdir().unwrap();
        let saves = dir.path().join("saves");
        fs::create_dir_all(saves.join("Snes9x")).unwrap();
        fs::write(saves.join("Snes9x").join("Chrono Trigger (USA).srm"), b"x").unwrap();
        fs::write(saves.join("Outro jogo.srm"), b"y").unwrap();
        fs::write(saves.join("Chrono Trigger (USA).state"), b"z").unwrap();

        let rom = PathBuf::from("/roms/snes/Chrono Trigger (USA).sfc");
        let found = find_saves(&rom, &[saves]);

        assert_eq!(found.len(), 1);
        assert!(found[0].path.ends_with("Snes9x/Chrono Trigger (USA).srm"));
        assert_eq!(found[0].size, 1);
    }

    #[test]
    fn acha_os_save_states_e_ignora_miniaturas() {
        let dir = tempfile::tempdir().unwrap();
        let states = dir.path().join("states");
        fs::create_dir_all(states.join("Snes9x")).unwrap();
        for f in [
            "Jogo (USA).state",
            "Jogo (USA).state1",
            "Jogo (USA).state.auto",
            "Jogo (USA).state1.png",
            "Jogo (USA) 2.state",
        ] {
            fs::write(states.join("Snes9x").join(f), b"s").unwrap();
        }
        let rom = PathBuf::from("/roms/snes/Jogo (USA).sfc");
        let mut names: Vec<String> = find_states(&rom, &[states])
            .iter()
            .map(|s| s.path.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(
            names,
            [
                "Jogo (USA).state",
                "Jogo (USA).state.auto",
                "Jogo (USA).state1"
            ]
        );
    }

    #[test]
    fn pasta_inexistente_nao_quebra() {
        let rom = PathBuf::from("/roms/snes/jogo.sfc");
        assert!(find_saves(&rom, &[PathBuf::from("/nao/existe")]).is_empty());
    }
}
