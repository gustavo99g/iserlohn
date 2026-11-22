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
}
