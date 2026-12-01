use std::collections::HashMap;

use serde::{Deserialize, Serialize};

/// `rename_all = "camelCase"`: `rom_path` no Rust vira `romPath` no JSON (JavaScript e Kotlin).
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchRequest {
    /// Pacote do RetroArch, por exemplo `com.retroarch.aarch64`.
    pub package_name: String,
    /// Caminho completo da ROM, por exemplo `/storage/emulated/0/ROMs/snes/jogo.sfc`.
    pub rom_path: String,
    /// Nome do core sem o sufixo, por exemplo `snes9x`.
    pub core: String,
    /// Fecha o emulador quando o Iserlohn volta para a frente (o jogo acabou).
    #[serde(default)]
    pub close_on_exit: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResponse {
    /// Milissegundos desde 1970.
    pub started_at: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Emulator {
    pub package_name: String,
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct EmulatorList {
    pub emulators: Vec<Emulator>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct StorageAccessRequest {
    /// Se `true` e ainda sem acesso, abre a tela de permissão do Android.
    pub request: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct StorageAccess {
    pub granted: bool,
}

/// Resposta do toque de vibração: `vibrated` é falso se o aparelho não tem motor.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Haptic {
    pub vibrated: bool,
}

/// Abre um emulador qualquer por intent (DuckStation, PPSSPP...).
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntentRequest {
    pub package_name: String,
    /// Classe da activity. Começando com `.`, o pacote vem na frente. Vazio: a activity principal.
    #[serde(default)]
    pub activity: Option<String>,
    #[serde(default)]
    pub action: Option<String>,
    /// Categoria do intent (por exemplo `android.intent.category.LAUNCHER`).
    #[serde(default)]
    pub category: Option<String>,
    /// URI em `setData`, por exemplo `content://...` da ROM. Aceita os modelos `{path}`, `{file}`,
    /// `{saf}` e `{provider}` (veja `launchIntent` no Kotlin), como os extras.
    #[serde(default)]
    pub data: Option<String>,
    #[serde(default)]
    pub extras: HashMap<String, String>,
    /// Só para o evento `gameExited` saber qual jogo era.
    #[serde(default)]
    pub rom_path: String,
    /// Fecha o emulador quando o Iserlohn volta para a frente (o jogo acabou).
    #[serde(default)]
    pub close_on_exit: bool,
}

/// Um armazenamento do aparelho: a memória interna ou um cartão SD.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Volume {
    /// `primary` na memória interna, `XXXX-XXXX` no SD.
    pub uuid: String,
    pub description: String,
    /// Por exemplo `/storage/1234-ABCD`. Vazio se o Android não informar.
    pub path: String,
    pub removable: bool,
    pub primary: bool,
    pub state: String,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct VolumeList {
    pub volumes: Vec<Volume>,
}
