use crate::hash::sha1_bytes;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Uma versão de save guardada no servidor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaveVersion {
    pub game_id: String,
    pub hash: String,
    pub parent_hash: Option<String>,
    pub size: i64,
    pub device: String,
    pub emulator: String,
    pub created_at: DateTime<Utc>,
    /// `save` (save do jogo) ou `state` (save state). Servidores da 0.4 não mandam: vale `save`.
    #[serde(default = "default_kind")]
    pub kind: String,
    /// Slot do state (`auto`, `1`...) ou vazio nos saves.
    #[serde(default)]
    pub slot: String,
    /// Nome do arquivo no aparelho que enviou (`Chrono Trigger (USA).srm`).
    #[serde(default)]
    pub file_name: String,
    /// Tempo total no jogo de quem enviou, quando ele sabe.
    #[serde(default)]
    pub play_ms: Option<i64>,
    /// Por que a versão entrou: `session`, `offline`, `conflict` ou `restore`.
    #[serde(default)]
    pub reason: String,
    /// Nome do jogo, quando o servidor conhece.
    #[serde(default)]
    pub title: String,
}

fn default_kind() -> String {
    "save".into()
}

/// Transforma um nome em parte de id: minúsculas sem acento, números e hífen.
/// `Chrono Trigger (USA)` vira `chrono-trigger-usa`.
pub fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        let c = match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' | 'ō' | 'Ō' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            'ñ' | 'Ñ' => 'n',
            // Acento separado da letra (nomes em NFD): "e" + "´" é o mesmo "é".
            '\u{300}'..='\u{36f}' => continue,
            c => c,
        };
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    out
}

/// Como o `slug`, mas sem misturar nomes diferentes: quando o nome tem letras que o `slug` joga
/// fora (japonês, cirílico...), o começo do hash dele vai no fim. Sem isso, dois jogos com nome
/// em japonês teriam o mesmo id e um save entraria no lugar do outro.
pub fn unique_slug(name: &str) -> String {
    let base = slug(name);
    let lost = name.chars().any(|c| !c.is_ascii() && c.is_alphanumeric() && slug(&c.to_string()).is_empty());
    if !lost && !base.is_empty() {
        return base;
    }
    let hash = &sha1_bytes(name.as_bytes())[..8];
    if base.is_empty() { hash.to_string() } else { format!("{base}-{hash}") }
}

/// Id do jogo no servidor: o sistema e o nome do arquivo, como `snes-chrono-trigger-usa`.
/// O mesmo arquivo em dois aparelhos dá o mesmo id, onde quer que esteja guardado.
pub fn game_id(system: &str, file_stem: &str) -> String {
    format!("{}-{}", slug(system), unique_slug(file_stem))
}

/// Nome do jogo pelo arquivo, sem a extensão. Alguns formatos usam sempre o mesmo nome de arquivo
/// (`Shenmue/disc.gdi`, `Jogo/EBOOT.PBP`): aí o nome é o da pasta.
pub fn rom_name(rom: &std::path::Path) -> String {
    let stem = rom.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    if matches!(stem.to_lowercase().as_str(), "disc" | "disk" | "eboot")
        && let Some(dir) = rom.parent().and_then(|p| p.file_name())
    {
        return dir.to_string_lossy().into_owned();
    }
    stem
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nome_pela_pasta() {
        let name = |p: &str| rom_name(std::path::Path::new(p));
        assert_eq!(name("/r/snes/Jogo (USA).sfc"), "Jogo (USA)");
        assert_eq!(name("/r/dreamcast/Shenmue/disc.gdi"), "Shenmue");
    }

    #[test]
    fn ids_de_jogo() {
        assert_eq!(game_id("snes", "Chrono Trigger (USA)"), "snes-chrono-trigger-usa");
        assert_eq!(game_id("psx", "Pokémon Stadium [!]"), "psx-pokemon-stadium");
        assert_eq!(slug("Ōkami"), "okami");
    }
    #[test]
    fn nomes_fora_do_alfabeto_latino_nao_se_misturam() {
        let a = game_id("snes", "ドラゴンクエスト");
        let b = game_id("snes", "ファイナルファンタジー");
        assert_ne!(a, b);
        assert_ne!(game_id("snes", "Mario 日本"), game_id("snes", "Mario 中国"));
        assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
        // Acento separado da letra (NFD, comum em arquivos vindos do Mac) dá o mesmo id.
        assert_eq!(game_id("psx", "Poke\u{301}mon"), game_id("psx", "Pokémon"));
        // Símbolos não contam: o id de quem já sincronizou continua igual.
        assert_eq!(game_id("snes", "Jogo ★ (USA)"), "snes-jogo-usa");
    }
}
