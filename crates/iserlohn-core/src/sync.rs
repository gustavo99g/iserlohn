use serde::{Deserialize, Serialize};

/// O que fazer com o save de um jogo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncAction {
    UpToDate, // local e servidor iguais
    Download, // só o servidor mudou
    Upload,   // só o aparelho mudou
    Conflict, // os dois mudaram: perguntar ao usuário
}

/// Decide a ação comparando três hashes, como o Git faz com o "merge base".
/// - `local`: hash do save neste aparelho (None se não existe).
/// - `base`: hash do último save sincronizado neste aparelho.
/// - `remote`: hash do save mais novo no servidor (None se não existe).
pub fn decide(local: Option<&str>, base: Option<&str>, remote: Option<&str>) -> SyncAction {
    if local == remote {
        return SyncAction::UpToDate; // iguais, inclusive os dois sem save
    }
    match (local, remote) {
        (Some(_), None) => SyncAction::Upload,
        (None, Some(_)) => SyncAction::Download,
        // Eu não mudei desde o último sync, então quem mudou foi o servidor.
        (Some(l), Some(_)) if Some(l) == base => SyncAction::Download,
        // O servidor não mudou, então quem mudou fui eu.
        (Some(_), Some(r)) if Some(r) == base => SyncAction::Upload,
        // Os dois mudaram.
        _ => SyncAction::Conflict,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use SyncAction::*;

    #[test]
    fn iguais() {
        assert_eq!(decide(Some("a"), Some("a"), Some("a")), UpToDate);
        assert_eq!(decide(None, None, None), UpToDate);
    }

    #[test]
    fn primeiro_save() {
        assert_eq!(decide(Some("a"), None, None), Upload);
    }

    #[test]
    fn aparelho_novo() {
        assert_eq!(decide(None, None, Some("a")), Download);
    }

    #[test]
    fn servidor_mudou() {
        assert_eq!(decide(Some("a"), Some("a"), Some("b")), Download);
    }

    #[test]
    fn eu_mudei() {
        assert_eq!(decide(Some("b"), Some("a"), Some("a")), Upload);
    }

    #[test]
    fn os_dois_mudaram() {
        assert_eq!(decide(Some("b"), Some("a"), Some("c")), Conflict);
    }
}
