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

/// Nome reduzido para comparar: sem o que vem entre parênteses/colchetes, só letras e números.
fn loose(name: &str) -> String {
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

/// Cartões de memória do DuckStation (`memcards/<nome>_1.mcd` e `_2.mcd`) de um jogo de PS1.
/// O DuckStation nomeia o cartão pelo título do jogo (o do banco de dados dele, sem região nem
/// disco) ou pelo nome do arquivo, conforme a configuração; `names` traz os dois. O cartão
/// compartilhado (`shared_card_1.mcd`) só entra quando o jogo não tem um cartão próprio.
pub fn find_memcards(names: &[String], dirs: &[PathBuf]) -> Vec<FoundSave> {
    let wanted: Vec<String> = names
        .iter()
        .map(|n| loose(n))
        .filter(|n| !n.is_empty())
        .collect();
    let mut own = Vec::new();
    let mut shared = Vec::new();
    for dir in dirs {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let is_card = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("mcd"));
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            // "Final Fantasy VII_1" -> "Final Fantasy VII"
            let base = stem
                .rsplit_once('_')
                .filter(|(_, n)| n.chars().all(|c| c.is_ascii_digit()))
                .map_or(stem, |(b, _)| b);
            let target = if !is_card {
                continue;
            } else if base.eq_ignore_ascii_case("shared_card") {
                &mut shared
            } else if wanted.contains(&loose(base)) {
                &mut own
            } else {
                continue;
            };
            let Ok(meta) = entry.metadata() else { continue };
            let Ok(sha1) = sha1_file(&path) else { continue };
            target.push(FoundSave {
                size: meta.len(),
                modified_ms: meta.modified().map(to_ms).unwrap_or(0),
                sha1,
                path,
            });
        }
    }
    let mut found = if own.is_empty() { shared } else { own };
    found.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    found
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
    fn acha_os_cartoes_do_duckstation_pelo_titulo() {
        let dir = tempfile::tempdir().unwrap();
        let cards = dir.path().join("memcards");
        fs::create_dir_all(&cards).unwrap();
        for f in [
            "Final Fantasy VII_1.mcd",
            "Final Fantasy VII_2.mcd",
            "Final Fantasy IX_1.mcd",
            "shared_card_1.mcd",
            "Final Fantasy VII_1.mcd.bak",
        ] {
            fs::write(cards.join(f), b"c").unwrap();
        }
        let names = [
            "Final Fantasy VII (USA)".to_string(),
            "Final Fantasy VII (USA) (Disc 1)".to_string(),
        ];
        let mut got: Vec<String> = find_memcards(&names, &[cards.clone()])
            .iter()
            .map(|s| s.path.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        got.sort();
        assert_eq!(got, ["Final Fantasy VII_1.mcd", "Final Fantasy VII_2.mcd"]);

        // Sem cartão próprio, mostra o compartilhado.
        let other = find_memcards(&["Crash Bandicoot (USA)".to_string()], &[cards]);
        assert_eq!(other.len(), 1);
        assert!(other[0].path.ends_with("shared_card_1.mcd"));
    }

    #[test]
    fn pasta_inexistente_nao_quebra() {
        let rom = PathBuf::from("/roms/snes/jogo.sfc");
        assert!(find_saves(&rom, &[PathBuf::from("/nao/existe")]).is_empty());
    }
}
