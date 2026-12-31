use crate::hash::sha1_file;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Extensões de save in-game que o RetroArch costuma gravar.
const SAVE_EXTENSIONS: &[&str] = &["srm", "sav"];

/// Outros arquivos de save que alguns núcleos gravam ao lado do `.srm` ou no lugar dele: relógio do
/// Game Boy (`rtc`), memória do Sega CD (`brm`), do Saturn e do cartucho dele (`bkr`, `bcr`,
/// `bup`), cartões do PS1 (`mcr`) e EEPROM, SRAM e flash soltas.
pub const EXTRA_EXTENSIONS: &[&str] = &["rtc", "brm", "bkr", "bcr", "bup", "mcr", "eep", "sra", "fla"];

/// Os arquivos extras que vale procurar no servidor mesmo quando o aparelho ainda não tem.
pub fn expected_extras(system: &str) -> &'static [&'static str] {
    match system {
        "gb" | "gbc" => &["rtc"],
        "segacd" => &["brm"],
        "saturn" => &["bkr", "bcr"],
        _ => &[],
    }
}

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
    find_with_ext(rom, dirs, SAVE_EXTENSIONS)
}

/// Os saves extras do jogo (`EXTRA_EXTENSIONS`), o mais novo de cada extensão.
pub fn find_extra_saves(rom: &Path, dirs: &[PathBuf]) -> Vec<(&'static str, FoundSave)> {
    EXTRA_EXTENSIONS
        .iter()
        .filter_map(|ext| Some((*ext, find_with_ext(rom, dirs, &[ext]).into_iter().next()?)))
        .collect()
}

fn find_with_ext(rom: &Path, dirs: &[PathBuf], exts: &[&str]) -> Vec<FoundSave> {
    let Some(stem) = rom.file_stem().and_then(|s| s.to_str()) else {
        return Vec::new();
    };

    let mut found = Vec::new();
    for dir in dirs {
        scan_dir_with(dir, stem, |p, s| is_save_of(p, s, exts), &mut found);
        // Um nível abaixo: saves/<core>/
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                if entry.path().is_dir() {
                    scan_dir_with(&entry.path(), stem, |p, s| is_save_of(p, s, exts), &mut found);
                }
            }
        }
    }
    found.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    found
}

/// Em que pasta o RetroArch deste aparelho guarda os arquivos do sistema da ROM, vista pelos dos
/// outros jogos: ao lado das ROMs, ou, com "ordenar por núcleo" ou "por pasta" ligado, eles ficam em `saves/<núcleo>/`
/// ou `saves/<sistema>/`. Olha `root` e um nível abaixo, e vale a pasta do arquivo mais novo.
/// `is_kind` diz se a extensão conta (saves ou states).
pub fn folder_in_use(rom: &Path, root: &Path, is_kind: impl Fn(&str) -> bool) -> Option<PathBuf> {
    let stems: std::collections::HashSet<String> = fs::read_dir(rom.parent()?)
        .ok()?
        .flatten()
        .filter_map(|e| Some(e.path().file_stem()?.to_string_lossy().into_owned()))
        .collect();
    let mut best: Option<(SystemTime, PathBuf)> = None;
    let mut look = |dir: &Path| {
        for e in fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            // "Jogo.srm" ou "Jogo.state.auto": o nome do jogo é o que vem antes da extensão.
            let ours = name
                .match_indices('.')
                .any(|(i, _)| is_kind(&name[i + 1..]) && stems.contains(&name[..i]));
            if !ours {
                continue;
            }
            if let Ok(at) = e.metadata().and_then(|m| m.modified())
                && best.as_ref().is_none_or(|(b, _)| at > *b)
            {
                best = Some((at, dir.to_path_buf()));
            }
        }
    };
    // Ao lado da ROM (saves "na pasta do conteúdo") e na pasta do RetroArch.
    look(rom.parent()?);
    look(root);
    for e in fs::read_dir(root).into_iter().flatten().flatten() {
        if e.path().is_dir() {
            look(&e.path());
        }
    }
    best.map(|(_, dir)| dir)
}

/// Onde o `retroarch.cfg` manda gravar os saves (`save`) ou os states (`savestate`) da ROM.
/// `core` é o nome do núcleo como o RetroArch mostra, usado na pasta quando a ordenação por
/// núcleo está ligada; sem ele, e com ela ligada, não dá para saber.
pub fn folder_from_cfg(cfg: &str, kind: &str, rom: &Path, root: &Path, core: Option<&str>) -> Option<PathBuf> {
    let get = |key: &str| {
        cfg.lines().find_map(|l| {
            let (k, v) = l.split_once('=')?;
            (k.trim() == key).then(|| v.trim().trim_matches('"').to_string())
        })
    };
    let on = |key: String| get(&key).as_deref() == Some("true");
    let parent = rom.parent()?;
    let (dir_key, plural) = if kind == "save" {
        ("savefile_directory", "savefiles")
    } else {
        ("savestate_directory", "savestates")
    };
    let dir = get(dir_key);
    let mut out = if on(format!("{plural}_in_content_dir")) {
        parent.to_path_buf()
    } else {
        match dir.as_deref() {
            Some("default") => parent.to_path_buf(),
            Some(d) if d.starts_with('/') => PathBuf::from(d),
            _ => root.to_path_buf(),
        }
    };
    if on(format!("sort_{plural}_by_content_enable")) {
        out.push(parent.file_name()?);
    }
    if on(format!("sort_{plural}_enable")) {
        out.push(core?);
    }
    Some(out)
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

fn scan_dir_with(
    dir: &Path,
    stem: &str,
    matches: impl Fn(&Path, &str) -> bool,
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

fn is_save_of(path: &Path, stem: &str, exts: &[&str]) -> bool {
    let same_stem = path.file_stem().and_then(|s| s.to_str()) == Some(stem);
    let ext_ok = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| exts.contains(&e.to_lowercase().as_str()))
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

/// Campos de texto de um `PARAM.SFO` (PSP e PS2): `TITLE`, `SAVEDATA_TITLE`, `DISC_ID`...
pub fn read_sfo(path: &Path) -> std::collections::HashMap<String, String> {
    let mut out = std::collections::HashMap::new();
    let Ok(b) = fs::read(path) else {
        return out;
    };
    let u16_at = |o: usize| {
        b.get(o..o + 2)
            .map(|x| u16::from_le_bytes([x[0], x[1]]) as usize)
    };
    let u32_at = |o: usize| {
        b.get(o..o + 4)
            .map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]) as usize)
    };
    if b.get(0..4) != Some(b"\0PSF") {
        return out;
    }
    let (Some(keys), Some(data), Some(n)) = (u32_at(8), u32_at(12), u32_at(16)) else {
        return out;
    };
    for i in 0..n.min(64) {
        let e = 20 + i * 16;
        let (Some(k), Some(fmt), Some(len), Some(d)) =
            (u16_at(e), u16_at(e + 2), u32_at(e + 4), u32_at(e + 12))
        else {
            break;
        };
        let Some(key) = b.get(keys + k..).and_then(|r| r.split(|c| *c == 0).next()) else {
            continue;
        };
        // 0x0204: texto UTF-8 terminado em zero.
        if fmt != 0x0204 {
            continue;
        }
        if let Some(v) = b.get(data + d..data + d + len) {
            let v = String::from_utf8_lossy(v.split(|c| *c == 0).next().unwrap_or(v));
            out.insert(
                String::from_utf8_lossy(key).into_owned(),
                v.trim().to_string(),
            );
        }
    }
    out
}

/// Saves e states do PPSSPP de um jogo. Os saves ficam em `PSP/SAVEDATA/<código><sufixo>/`, com o
/// título do jogo no `PARAM.SFO`: é por ele que o jogo é achado. Os states (`PSP/PPSSPP_STATE/
/// <código>_1.00_<n>.ppst`) usam o código do jogo, que vem dos saves achados.
/// Devolve os saves (a pasta de cada um), os states e o nome de cada item para mostrar.
pub fn find_ppsspp(
    names: &[String],
    psp_dirs: &[PathBuf],
) -> (Vec<FoundSave>, Vec<FoundSave>, Vec<(PathBuf, String)>) {
    let wanted: Vec<String> = names
        .iter()
        .map(|n| loose(n))
        .filter(|n| !n.is_empty())
        .collect();
    let mut saves = Vec::new();
    let mut states = Vec::new();
    let mut labels = Vec::new();
    let mut ids: Vec<String> = Vec::new();
    for psp in psp_dirs {
        let Ok(rd) = fs::read_dir(psp.join("SAVEDATA")) else {
            continue;
        };
        for e in rd.flatten() {
            let dir = e.path();
            let sfo = read_sfo(&dir.join("PARAM.SFO"));
            let Some(title) = sfo.get("TITLE") else {
                continue;
            };
            if !wanted.contains(&loose(title)) {
                continue;
            }
            let folder = e.file_name().to_string_lossy().into_owned();
            // `get`: um nome fora do ASCII pode não ter um caractere terminando no byte 9.
            if let Some(id) = folder.get(..9).filter(|id| !ids.iter().any(|x| x == id)) {
                ids.push(id.to_string());
            }
            let (mut size, mut modified) = (0, 0);
            for f in fs::read_dir(&dir).into_iter().flatten().flatten() {
                if let Ok(m) = f.metadata() {
                    size += m.len();
                    modified = modified.max(m.modified().map(to_ms).unwrap_or(0));
                }
            }
            let Ok(sha1) = sha1_file(&dir.join("PARAM.SFO")) else {
                continue;
            };
            let label = sfo
                .get("SAVEDATA_TITLE")
                .filter(|t| !t.is_empty())
                .cloned()
                .unwrap_or(folder);
            labels.push((dir.clone(), label));
            saves.push(FoundSave {
                path: dir,
                size,
                modified_ms: modified,
                sha1,
            });
        }
    }
    for psp in psp_dirs {
        let Ok(rd) = fs::read_dir(psp.join("PPSSPP_STATE")) else {
            continue;
        };
        for e in rd.flatten() {
            let path = e.path();
            let name = e.file_name().to_string_lossy().into_owned();
            if !name.ends_with(".ppst") || !ids.iter().any(|id| name.starts_with(id.as_str())) {
                continue;
            }
            let Ok(meta) = e.metadata() else { continue };
            let Ok(sha1) = sha1_file(&path) else { continue };
            // "ULUS10041_1.00_0.ppst" -> slot 0; "..._undo.ppst" e afins ficam com o nome do arquivo.
            let slot = name
                .trim_end_matches(".ppst")
                .rsplit('_')
                .next()
                .and_then(|n| n.parse::<u32>().ok());
            if let Some(n) = slot {
                labels.push((path.clone(), format!("Slot {}", n + 1)));
            }
            states.push(FoundSave {
                size: meta.len(),
                modified_ms: meta.modified().map(to_ms).unwrap_or(0),
                sha1,
                path,
            });
        }
    }
    saves.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    states.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    (saves, states, labels)
}

/// Cartões de memória do PCSX2 e derivados (ARMSX2, NetherSX2): `memcards/Mcd001.ps2`. São um só
/// para todos os jogos, então entram todos os achados.
/// A mesma pasta pode chegar por dois caminhos (link, maiúsculas): cada arquivo entra uma vez só.
/// Com o `inis/*.ini` do emulador ao lado, entram só os cartões ligados (`Slot1_Enable`).
pub fn find_ps2_cards(dirs: &[PathBuf]) -> Vec<FoundSave> {
    let mut found = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut any_ini = false;
    for dir in dirs {
        let Ok(rd) = fs::read_dir(dir) else { continue };
        let enabled = dir
            .parent()
            .and_then(|p| ps2_enabled_cards(&p.join("inis")));
        any_ini |= enabled.is_some();
        for e in rd.flatten() {
            let path = e.path();
            let is_card = path
                .extension()
                .and_then(|x| x.to_str())
                .is_some_and(|x| x.eq_ignore_ascii_case("ps2"));
            if !is_card {
                continue;
            }
            let name = e.file_name().to_string_lossy().to_lowercase();
            if enabled.as_ref().is_some_and(|on| !on.contains(&name)) {
                continue;
            }
            let key = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
            if !seen.insert(key) {
                continue;
            }
            let Ok(meta) = e.metadata() else { continue };
            let Ok(sha1) = sha1_file(&path) else { continue };
            found.push(FoundSave {
                size: meta.len(),
                modified_ms: meta.modified().map(to_ms).unwrap_or(0),
                sha1,
                path,
            });
        }
    }
    found.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    // O mesmo cartão em duas pastas (a de dados do app e uma cópia na raiz, por exemplo): fica o
    // mais novo, que é o que o emulador está usando.
    let mut names = std::collections::HashSet::new();
    found.retain(|s| {
        let name = s
            .path
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase());
        names.insert(name)
    });
    // Sem ini legível, não dá para saber quais slots estão ligados. O PCSX2 cria o Mcd001 e o
    // Mcd002, mas só liga o 1: fica o cartão mexido por último, que é o que está em uso.
    if !any_ini {
        found.truncate(1);
    }
    found
}

/// Código do disco e rótulo de um save state do DuckStation (`SLUS-01234_1.sav`,
/// `SLUS-01234_resume.sav`) ou do PCSX2 (`SLUS-20946 (ABCD1234).01.p2s`).
pub fn serial_state(file: &str) -> Option<(String, String)> {
    let lower = file.to_lowercase();
    if let Some(stem) = lower.strip_suffix(".sav").map(|_| &file[..file.len() - 4]) {
        let (serial, slot) = stem.rsplit_once('_')?;
        let label = if slot.eq_ignore_ascii_case("resume") {
            "Save state automático".to_string()
        } else {
            format!("Save state, slot {}", slot.parse::<u32>().ok()?)
        };
        return Some((serial.to_string(), label));
    }
    if let Some(stem) = lower.strip_suffix(".p2s").map(|_| &file[..file.len() - 4]) {
        let (head, slot) = stem.rsplit_once('.')?;
        let serial = head.split(" (").next().unwrap_or(head).trim();
        let label = match slot.parse::<u32>() {
            Ok(n) => format!("Save state, slot {n}"),
            Err(_) => "Save state".to_string(),
        };
        return Some((serial.to_string(), label));
    }
    None
}

/// Save states que usam o código do disco no nome (DuckStation, ARMSX2, NetherSX2). Entram os do
/// código já conhecido (`serials`) e os que mudaram a partir de `since_ms` (o jogo que acabou de
/// rodar é o único que pode ter mexido neles). Volta os states, o rótulo de cada um e os códigos
/// achados pelo horário, para o app lembrar deles da próxima vez.
pub fn find_serial_states(
    dirs: &[PathBuf],
    serials: &[String],
    since_ms: Option<u64>,
) -> (Vec<FoundSave>, Vec<(PathBuf, String)>, Vec<String>) {
    let mut found = Vec::new();
    let mut labels = Vec::new();
    let mut learned: Vec<String> = Vec::new();
    for dir in dirs {
        let Ok(rd) = fs::read_dir(dir) else { continue };
        for e in rd.flatten() {
            let path = e.path();
            let name = e.file_name().to_string_lossy().into_owned();
            let Some((serial, label)) = serial_state(&name) else {
                continue;
            };
            let Ok(meta) = e.metadata() else { continue };
            let modified_ms = meta.modified().map(to_ms).unwrap_or(0);
            let known = serials.iter().any(|s| s.eq_ignore_ascii_case(&serial));
            let recent = since_ms.is_some_and(|t| modified_ms >= t);
            if !known && !recent {
                continue;
            }
            if !known && !learned.contains(&serial) {
                learned.push(serial.clone());
            }
            let Ok(sha1) = sha1_file(&path) else { continue };
            labels.push((path.clone(), label));
            found.push(FoundSave {
                size: meta.len(),
                modified_ms,
                sha1,
                path,
            });
        }
    }
    found.sort_by_key(|s| std::cmp::Reverse(s.modified_ms));
    (found, labels, learned)
}

/// Código do disco de PS1 ou PS2 (`SLUS-01234`) lido do `SYSTEM.CNF` dentro da imagem
/// (`BOOT = cdrom:\SLUS_012.34;1`). Funciona com `.iso`, `.bin` e `.img`; um `.cue` ou `.m3u`
/// aponta para o primeiro arquivo dele. Imagem comprimida (`.chd`, `.pbp`) volta `None`.
pub fn disc_serial(path: &Path) -> Option<String> {
    use std::io::Read;
    let ext = path.extension()?.to_str()?.to_lowercase();
    if ext == "cue" || ext == "m3u" {
        let text = fs::read_to_string(path).ok()?;
        let first = text.lines().find_map(|l| {
            let l = l.trim();
            if ext == "m3u" {
                (!l.is_empty() && !l.starts_with('#')).then(|| l.to_string())
            } else {
                let rest = l
                    .strip_prefix("FILE ")
                    .or_else(|| l.strip_prefix("file "))?;
                let name = rest.split('"').nth(1).map(str::to_string);
                name.or_else(|| rest.split_whitespace().next().map(str::to_string))
            }
        })?;
        return disc_serial(&path.parent()?.join(first));
    }
    if !matches!(ext.as_str(), "iso" | "bin" | "img") {
        return None;
    }
    // O SYSTEM.CNF fica no começo do disco; 16 MB cobrem PS1 (setores de 2352) e PS2.
    let mut buf = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(16 << 20)
        .read_to_end(&mut buf)
        .ok()?;
    serial_in_cnf(&buf)
}

/// Acha `BOOT... = cdrom...:\XXXX_123.45;1` num pedaço do disco e devolve `XXXX-12345`.
fn serial_in_cnf(buf: &[u8]) -> Option<String> {
    let mut i = 0;
    while let Some(at) = find(&buf[i..], b"BOOT").map(|p| p + i) {
        i = at + 4;
        let line = &buf[at..buf.len().min(at + 80)];
        let Some(colon) = find(line, b"cdrom")
            .and_then(|c| line[c..].iter().position(|&b| b == b':').map(|p| c + p))
        else {
            continue;
        };
        let rest: String = line[colon + 1..]
            .iter()
            .map(|&b| b as char)
            .skip_while(|&c| c == '\\' || c == '/')
            .take_while(|&c| c != ';' && c != '\r' && c != '\n')
            .collect();
        let name = rest.rsplit(['\\', '/']).next().unwrap_or(&rest);
        let (pre, num) = name.split_once('_')?;
        let digits: String = num.chars().filter(|c| c.is_ascii_digit()).collect();
        if pre.len() == 4 && pre.chars().all(|c| c.is_ascii_alphabetic()) && digits.len() == 5 {
            return Some(format!("{}-{digits}", pre.to_uppercase()));
        }
    }
    None
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// Códigos dos states do DuckStation cujo cabeçalho tem o título do jogo: o `.sav` começa com
/// `DUCK`, a versão, o título (128 bytes) e o código (32 bytes). Assim os states antigos aparecem
/// sem precisar de uma sessão pelo Iserlohn.
pub fn duckstation_serials(names: &[String], dirs: &[PathBuf]) -> Vec<String> {
    use std::io::Read;
    let wanted: Vec<String> = names
        .iter()
        .map(|n| loose(n))
        .filter(|n| !n.is_empty())
        .collect();
    let text =
        |b: &[u8]| String::from_utf8_lossy(b.split(|&c| c == 0).next().unwrap_or(&[])).into_owned();
    let mut out = Vec::new();
    for dir in dirs {
        let Ok(rd) = fs::read_dir(dir) else { continue };
        for e in rd.flatten() {
            let path = e.path();
            if !path
                .extension()
                .and_then(|x| x.to_str())
                .is_some_and(|x| x.eq_ignore_ascii_case("sav"))
            {
                continue;
            }
            let mut head = [0u8; 168];
            let ok = fs::File::open(&path)
                .and_then(|mut f| f.read_exact(&mut head))
                .is_ok();
            if !ok || &head[..4] != b"DUCK" {
                continue;
            }
            let (title, serial) = (text(&head[8..136]), text(&head[136..168]));
            if !serial.is_empty() && wanted.contains(&loose(&title)) && !out.contains(&serial) {
                out.push(serial);
            }
        }
    }
    out
}

/// Cartões ligados nas configurações do PCSX2 (`[MemoryCards]`, `SlotN_Enable` e `SlotN_Filename`),
/// em minúsculas. `None` quando não há ini legível.
fn ps2_enabled_cards(inis: &Path) -> Option<Vec<String>> {
    let rd = fs::read_dir(inis).ok()?;
    for e in rd.flatten() {
        let Ok(text) = fs::read_to_string(e.path()) else {
            continue;
        };
        if !text.contains("Slot1_Filename") {
            continue;
        }
        let get = |key: &str| {
            text.lines().find_map(|l| {
                let (k, v) = l.split_once('=')?;
                (k.trim() == key).then(|| v.trim().to_string())
            })
        };
        let mut on = Vec::new();
        for slot in 1..=2 {
            let enabled =
                get(&format!("Slot{slot}_Enable")).is_none_or(|v| v.eq_ignore_ascii_case("true"));
            if let (true, Some(f)) = (enabled, get(&format!("Slot{slot}_Filename"))) {
                on.push(f.to_lowercase());
            }
        }
        return Some(on);
    }
    None
}

fn to_ms(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Um PARAM.SFO mínimo com os campos de texto dados, para os testes.
fn sfo_bytes(fields: &[(&str, &str)]) -> Vec<u8> {
    let mut keys = Vec::new();
    let mut data = Vec::new();
    let mut entries = Vec::new();
    for (k, v) in fields {
        let ko = keys.len() as u16;
        keys.extend_from_slice(k.as_bytes());
        keys.push(0);
        let d = data.len() as u32;
        let mut val = v.as_bytes().to_vec();
        val.push(0);
        let len = val.len() as u32;
        data.extend_from_slice(&val);
        while data.len() % 4 != 0 {
            data.push(0);
        }
        entries.extend_from_slice(&ko.to_le_bytes());
        entries.extend_from_slice(&0x0204u16.to_le_bytes());
        entries.extend_from_slice(&len.to_le_bytes());
        entries.extend_from_slice(&len.to_le_bytes());
        entries.extend_from_slice(&d.to_le_bytes());
    }
    let key_off = 20 + entries.len() as u32;
    let data_off = key_off + keys.len() as u32;
    let mut out = b"\0PSF".to_vec();
    out.extend_from_slice(&0x0101u32.to_le_bytes());
    out.extend_from_slice(&key_off.to_le_bytes());
    out.extend_from_slice(&data_off.to_le_bytes());
    out.extend_from_slice(&(fields.len() as u32).to_le_bytes());
    out.extend(entries);
    out.extend(keys);
    out.extend(data);
    out
}

/// PARAM.SFO só com o título do jogo, para os testes de quem usa este crate.
#[doc(hidden)]
pub fn tiny_sfo(title: &str) -> Vec<u8> {
    sfo_bytes(&[("TITLE", title)])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acha_saves_e_states_do_ppsspp_pelo_titulo() {
        let dir = tempfile::tempdir().unwrap();
        let psp = dir.path().join("PSP");
        let save = psp.join("SAVEDATA/ULUS10336DATA00");
        fs::create_dir_all(&save).unwrap();
        fs::write(
            save.join("PARAM.SFO"),
            sfo_bytes(&[
                ("TITLE", "Crisis Core: Final Fantasy VII"),
                ("SAVEDATA_TITLE", "Capítulo 3"),
            ]),
        )
        .unwrap();
        fs::write(save.join("DATA.BIN"), b"x").unwrap();
        let other = psp.join("SAVEDATA/ULUS10041DATA00");
        fs::create_dir_all(&other).unwrap();
        fs::write(other.join("PARAM.SFO"), sfo_bytes(&[("TITLE", "Outro Jogo")])).unwrap();
        let st = psp.join("PPSSPP_STATE");
        fs::create_dir_all(&st).unwrap();
        fs::write(st.join("ULUS10336_1.00_0.ppst"), b"s").unwrap();
        fs::write(st.join("ULUS10041_1.00_0.ppst"), b"s").unwrap();

        let (saves, states, labels) =
            find_ppsspp(&["Crisis Core - Final Fantasy VII (USA)".into()], &[psp]);
        assert_eq!(saves.len(), 1);
        assert!(saves[0].path.ends_with("ULUS10336DATA00"));
        assert_eq!(states.len(), 1);
        assert!(states[0].path.ends_with("ULUS10336_1.00_0.ppst"));
        assert!(labels.iter().any(|(_, l)| l == "Capítulo 3"));
        assert!(labels.iter().any(|(_, l)| l == "Slot 1"));
    }

    #[test]
    fn pasta_do_psp_com_nome_fora_do_ascii() {
        let dir = tempfile::tempdir().unwrap();
        let save = dir.path().join("SAVEDATA/Aセーブデータ");
        fs::create_dir_all(&save).unwrap();
        fs::write(save.join("PARAM.SFO"), tiny_sfo("Jogo")).unwrap();
        let (saves, _, _) = find_ppsspp(&["Jogo".into()], &[dir.path().to_path_buf()]);
        assert_eq!(saves.len(), 1);
    }

    #[test]
    fn codigo_do_disco_e_cabecalho_do_duckstation() {
        let dir = tempfile::tempdir().unwrap();
        let mut img = vec![0u8; 40_000];
        img.extend_from_slice(b"BOOT2 = cdrom0:\\SLUS_209.46;1\r\nVER = 1.00\r\n");
        fs::write(dir.path().join("Xenosaga II (Disc 1).iso"), &img).unwrap();
        fs::write(
            dir.path().join("jogo.cue"),
            "FILE \"Xenosaga II (Disc 1).iso\" BINARY\n",
        )
        .unwrap();
        assert_eq!(
            disc_serial(&dir.path().join("jogo.cue")).as_deref(),
            Some("SLUS-20946")
        );
        assert_eq!(
            serial_in_cnf(b"BOOT = cdrom:SCES_000.01;1"),
            Some("SCES-00001".into())
        );

        let mut sav = b"DUCK\x06\0\0\0".to_vec();
        let mut title = b"Final Fantasy VII (Disc 1)".to_vec();
        title.resize(128, 0);
        let mut serial = b"SCUS-94163".to_vec();
        serial.resize(32, 0);
        sav.extend(title);
        sav.extend(serial);
        fs::write(dir.path().join("SCUS-94163_1.sav"), &sav).unwrap();
        let got = duckstation_serials(&["Final Fantasy VII".into()], &[dir.path().to_path_buf()]);
        assert_eq!(got, vec!["SCUS-94163".to_string()]);
    }

    #[test]
    fn states_pelo_codigo_do_disco() {
        assert_eq!(
            serial_state("SLUS-01234_1.sav"),
            Some(("SLUS-01234".into(), "Save state, slot 1".into()))
        );
        assert_eq!(
            serial_state("SLUS-01234_resume.sav"),
            Some(("SLUS-01234".into(), "Save state automático".into()))
        );
        assert_eq!(
            serial_state("SLUS-20946 (ABCD1234).02.p2s"),
            Some(("SLUS-20946".into(), "Save state, slot 2".into()))
        );
        assert_eq!(serial_state("SLUS-20946 (ABCD1234).02.p2s.backup"), None);
        assert_eq!(serial_state("Crash.srm"), None);

        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("SLUS-01234_1.sav"), b"a").unwrap();
        fs::write(dir.path().join("SCES-00001_2.sav"), b"b").unwrap();
        let dirs = [dir.path().to_path_buf()];
        // Pelo código já conhecido.
        let (found, labels, learned) = find_serial_states(&dirs, &["slus-01234".into()], None);
        assert_eq!(found.len(), 1);
        assert_eq!(labels[0].1, "Save state, slot 1");
        assert!(learned.is_empty());
        // Pelo horário: entram todos que mudaram e os códigos voltam para o app guardar.
        let (found, _, mut learned) = find_serial_states(&dirs, &[], Some(0));
        learned.sort();
        assert_eq!(found.len(), 2);
        assert_eq!(
            learned,
            vec!["SCES-00001".to_string(), "SLUS-01234".to_string()]
        );
        // Sem código e sem horário, nada.
        assert!(find_serial_states(&dirs, &[], None).0.is_empty());
    }

    #[test]
    fn cartoes_do_pcsx2() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("Mcd001.ps2"), b"c").unwrap();
        fs::write(dir.path().join("leia.txt"), b"x").unwrap();
        let found = find_ps2_cards(&[dir.path().to_path_buf(), dir.path().to_path_buf()]);
        assert_eq!(found.len(), 1, "a mesma pasta duas vezes não duplica");
        let other = tempfile::tempdir().unwrap();
        fs::write(other.path().join("Mcd001.ps2"), b"c").unwrap();
        let found = find_ps2_cards(&[dir.path().to_path_buf(), other.path().to_path_buf()]);
        assert_eq!(
            found.len(),
            1,
            "o mesmo cartão em duas pastas aparece uma vez"
        );

        // Com o ini, só o cartão ligado.
        let data = tempfile::tempdir().unwrap();
        let cards = data.path().join("memcards");
        fs::create_dir_all(&cards).unwrap();
        fs::create_dir_all(data.path().join("inis")).unwrap();
        fs::write(cards.join("Mcd001.ps2"), b"1").unwrap();
        fs::write(cards.join("Mcd002.ps2"), b"2").unwrap();
        fs::write(
            data.path().join("inis/PCSX2.ini"),
            "[MemoryCards]\nSlot1_Enable = true\nSlot1_Filename = Mcd001.ps2\nSlot2_Enable = false\nSlot2_Filename = Mcd002.ps2\n",
        )
        .unwrap();
        let found = find_ps2_cards(&[cards]);
        assert_eq!(found.len(), 1);
        assert!(found[0].path.ends_with("Mcd001.ps2"));
    }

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
    fn pasta_que_o_retroarch_usa() {
        let dir = tempfile::tempdir().unwrap();
        let (roms, root) = (dir.path().join("snes"), dir.path().join("saves"));
        fs::create_dir_all(&roms).unwrap();
        fs::create_dir_all(root.join("Snes9x")).unwrap();
        for g in ["A.sfc", "Novo.sfc"] {
            fs::write(roms.join(g), b"r").unwrap();
        }
        let rom = roms.join("Novo.sfc");
        let is_save = |e: &str| e == "srm";
        assert_eq!(folder_in_use(&rom, &root, is_save), None);
        fs::write(root.join("Outro sistema.srm"), b"x").unwrap();
        fs::write(root.join("Snes9x/A.srm"), b"x").unwrap();
        assert_eq!(folder_in_use(&rom, &root, is_save), Some(root.join("Snes9x")));

        let cfg = "savefile_directory = \"/x/saves\"\nsort_savefiles_enable = \"true\"\nsort_savefiles_by_content_enable = \"true\"\nsavestates_in_content_dir = \"true\"\n";
        assert_eq!(folder_from_cfg(cfg, "save", &rom, &root, Some("Snes9x")), Some(PathBuf::from("/x/saves/snes/Snes9x")));
        assert_eq!(folder_from_cfg(cfg, "save", &rom, &root, None), None);
        assert_eq!(folder_from_cfg(cfg, "savestate", &rom, &root, None), Some(roms.clone()));
        assert_eq!(folder_from_cfg("", "save", &rom, &root, None), Some(root));
    }

    #[test]
    fn saves_extras_do_retroarch() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("Jogo.srm"), b"s").unwrap();
        fs::write(dir.path().join("Jogo.rtc"), b"r").unwrap();
        fs::write(dir.path().join("Outro.rtc"), b"r").unwrap();
        let rom = PathBuf::from("/roms/gb/Jogo.gb");
        let extras = find_extra_saves(&rom, &[dir.path().to_path_buf()]);
        assert_eq!(extras.len(), 1);
        assert_eq!(extras[0].0, "rtc");
        assert_eq!(find_saves(&rom, &[dir.path().to_path_buf()]).len(), 1);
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
        let mut got: Vec<String> = find_memcards(&names, std::slice::from_ref(&cards))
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
