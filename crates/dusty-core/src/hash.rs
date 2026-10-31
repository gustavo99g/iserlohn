use sha1::{Digest, Sha1};
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

/// SHA-1 de um bloco de bytes, em hexadecimal.
pub fn sha1_bytes(data: &[u8]) -> String {
    hex::encode(Sha1::digest(data))
}

/// SHA-1 de um arquivo, lido em pedaços de 64 KB para não carregar tudo na memória.
pub fn sha1_file(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_de_texto_conhecido() {
        assert_eq!(
            sha1_bytes(b"abc"),
            "a9993e364706816aba3e25717850c26c9cd0d89d"
        );
    }

    #[test]
    fn arquivo_e_bytes_dao_o_mesmo_hash() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("jogo.srm");
        std::fs::write(&path, b"save de teste").unwrap();
        assert_eq!(sha1_file(&path).unwrap(), sha1_bytes(b"save de teste"));
    }
}
