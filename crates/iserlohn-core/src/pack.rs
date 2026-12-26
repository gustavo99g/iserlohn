//! Pacote de pastas de save (PPSSPP): várias pastas viram um arquivo só, para subir e baixar
//! como um save comum. O formato é fixo e ordenado, então as mesmas pastas dão sempre os mesmos
//! bytes e o mesmo hash, e o sync percebe quando nada mudou.
//!
//! Formato: `ISLPACK1\n`, e para cada arquivo (em ordem de caminho) o tamanho do caminho (u32,
//! little endian), o caminho relativo com `/` (`ULUS10041DATA00/DATA.BIN`), o tamanho dos dados
//! (u64) e os dados.
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

const MAGIC: &[u8] = b"ISLPACK1\n";

/// Junta as pastas (cada uma com os arquivos de dentro, sem subpastas) num pacote.
pub fn pack_dirs(dirs: &[PathBuf]) -> io::Result<Vec<u8>> {
    let mut files: Vec<(String, PathBuf)> = Vec::new();
    for d in dirs {
        let Some(folder) = d.file_name().map(|n| n.to_string_lossy().into_owned()) else {
            continue;
        };
        for e in fs::read_dir(d)?.flatten() {
            if e.file_type().map(|t| t.is_file()).unwrap_or(false) {
                files.push((format!("{folder}/{}", e.file_name().to_string_lossy()), e.path()));
            }
        }
    }
    files.sort();
    let mut out = MAGIC.to_vec();
    for (rel, path) in files {
        let data = fs::read(&path)?;
        out.extend_from_slice(&(rel.len() as u32).to_le_bytes());
        out.extend_from_slice(rel.as_bytes());
        out.extend_from_slice(&(data.len() as u64).to_le_bytes());
        out.extend_from_slice(&data);
    }
    Ok(out)
}

/// Lê o pacote: (caminho relativo, dados) de cada arquivo. Recusa caminhos que saiam da pasta.
pub fn read_pack(bytes: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut rest = bytes.strip_prefix(MAGIC).ok_or("não é um pacote de saves do Iserlohn")?;
    let take = |n: usize, rest: &mut &[u8]| -> Result<Vec<u8>, String> {
        if rest.len() < n {
            return Err("pacote de saves cortado".into());
        }
        let (a, b) = rest.split_at(n);
        *rest = b;
        Ok(a.to_vec())
    };
    let mut out = Vec::new();
    while !rest.is_empty() {
        let len = u32::from_le_bytes(take(4, &mut rest)?.try_into().unwrap()) as usize;
        let rel = String::from_utf8(take(len, &mut rest)?).map_err(|_| "nome inválido no pacote")?;
        let size = u64::from_le_bytes(take(8, &mut rest)?.try_into().unwrap()) as usize;
        let data = take(size, &mut rest)?;
        let p = Path::new(&rel);
        let parts: Vec<_> = p.components().collect();
        if parts.len() != 2 || !parts.iter().all(|c| matches!(c, Component::Normal(_))) {
            return Err(format!("caminho inválido no pacote: {rel}"));
        }
        out.push((rel, data));
    }
    Ok(out)
}

/// Grava o pacote dentro de `into` (a pasta `SAVEDATA`). Devolve as pastas gravadas.
pub fn unpack(bytes: &[u8], into: &Path) -> Result<Vec<String>, String> {
    let files = read_pack(bytes)?;
    let mut folders: Vec<String> = Vec::new();
    for (rel, data) in files {
        let dest = into.join(&rel);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("não criei {}: {e}", parent.display()))?;
        }
        let tmp = dest.with_extension("iserlohn-tmp");
        fs::write(&tmp, &data).map_err(|e| format!("não gravei {}: {e}", dest.display()))?;
        fs::rename(&tmp, &dest).map_err(|e| format!("não gravei {}: {e}", dest.display()))?;
        let folder = rel.split('/').next().unwrap_or_default().to_string();
        if !folders.contains(&folder) {
            folders.push(folder);
        }
    }
    Ok(folders)
}

/// Como o `unpack`, mas as pastas do jogo ficam iguais às do pacote: sai de `into` a pasta de
/// `current` (as do jogo no aparelho) que o pacote não tem, e o arquivo que sobrar nas que ele
/// tem. Sem isso, um slot apagado em outro aparelho voltaria no próximo envio. Quem chama faz a
/// cópia de segurança antes.
pub fn unpack_exact(bytes: &[u8], into: &Path, current: &[PathBuf]) -> Result<Vec<String>, String> {
    let files: Vec<PathBuf> = read_pack(bytes)?.into_iter().map(|(rel, _)| into.join(rel)).collect();
    if files.is_empty() {
        return Err("o pacote de saves veio vazio".into());
    }
    let folders = unpack(bytes, into)?;
    for dir in current.iter().filter(|d| d.parent() == Some(into)) {
        let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if !folders.contains(&name) {
            fs::remove_dir_all(dir).map_err(|e| format!("não tirei {}: {e}", dir.display()))?;
        }
    }
    for folder in &folders {
        for e in fs::read_dir(into.join(folder)).map_err(|e| e.to_string())?.flatten() {
            let extra = e.file_type().is_ok_and(|t| t.is_file()) && !files.contains(&e.path());
            if extra {
                fs::remove_file(e.path()).map_err(|err| format!("não tirei {}: {err}", e.path().display()))?;
            }
        }
    }
    Ok(folders)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ida_e_volta_com_o_mesmo_hash() {
        let a = tempfile::tempdir().unwrap();
        let s1 = a.path().join("ULUS10041DATA00");
        let s2 = a.path().join("ULUS10041DATA01");
        fs::create_dir_all(&s1).unwrap();
        fs::create_dir_all(&s2).unwrap();
        fs::write(s1.join("DATA.BIN"), b"um").unwrap();
        fs::write(s1.join("PARAM.SFO"), b"sfo").unwrap();
        fs::write(s2.join("DATA.BIN"), b"dois").unwrap();
        let p1 = pack_dirs(&[s2.clone(), s1.clone()]).unwrap();
        let p2 = pack_dirs(&[s1.clone(), s2.clone()]).unwrap();
        assert_eq!(p1, p2, "a ordem das pastas não muda o pacote");

        let b = tempfile::tempdir().unwrap();
        let folders = unpack(&p1, b.path()).unwrap();
        assert_eq!(folders, vec!["ULUS10041DATA00", "ULUS10041DATA01"]);
        assert_eq!(fs::read(b.path().join("ULUS10041DATA01/DATA.BIN")).unwrap(), b"dois");
        let again = pack_dirs(&[b.path().join("ULUS10041DATA00"), b.path().join("ULUS10041DATA01")]).unwrap();
        assert_eq!(again, p1);
    }

    #[test]
    fn recusa_caminho_para_fora() {
        let mut p = MAGIC.to_vec();
        let rel = b"../fora";
        p.extend_from_slice(&(rel.len() as u32).to_le_bytes());
        p.extend_from_slice(rel);
        p.extend_from_slice(&1u64.to_le_bytes());
        p.push(b'x');
        assert!(read_pack(&p).is_err());
        assert!(read_pack(b"lixo").is_err());
        assert!(read_pack(&MAGIC[..]).unwrap().is_empty());
    }
}
