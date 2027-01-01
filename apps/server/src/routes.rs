use crate::AppState;
use crate::error::AppError;
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, Query, Request, State};
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use iserlohn_core::hash::sha1_bytes;
use iserlohn_core::models::SaveVersion;
use serde::Deserialize;

/// Maior arquivo aceito: um state de PS2 passa de 10 MB, um cartão de memória de PS2 tem 8 MB.
const MAX_UPLOAD: usize = 64 * 1024 * 1024;

pub fn router(state: AppState) -> Router {
    // Tudo que mexe em saves passa pelo `require_token`; o /health fica aberto.
    let protected = Router::new()
        .route("/auth/check", get(health))
        .route("/saves", get(all_latest))
        .route("/games/{game_id}/saves", get(list_saves).post(upload_save))
        .route("/games/{game_id}/saves/latest", get(latest_save))
        .route("/games/{game_id}/saves/{hash}/file", get(download_save))
        .route("/games/{game_id}/saves/{hash}/restore", post(restore_save))
        .route("/library", get(library).put(library_put))
        .route("/backup", get(backup_status))
        .route("/wishlist", get(wishlist))
        .route("/wishlist/{id}", put(wish_add).delete(wish_remove))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_token));

    Router::new()
        .route("/health", get(health))
        .route("/health/db", get(health_db))
        .merge(protected)
        .layer(DefaultBodyLimit::max(MAX_UPLOAD))
        .with_state(state)
}

async fn health() -> &'static str {
    "ok"
}

/// Para a verificação de saúde do contêiner: o servidor responde e fala com o banco.
async fn health_db(State(state): State<AppState>) -> Result<&'static str, AppError> {
    sqlx::query("SELECT 1").execute(&state.db).await?;
    Ok("ok")
}

/// Exige `Authorization: Bearer <API_TOKEN>` quando o servidor tem um token configurado.
async fn require_token(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, AppError> {
    if let Some(expected) = &state.api_token {
        let sent = req
            .headers()
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .unwrap_or("");
        if !same_secret(sent.as_bytes(), expected.as_bytes()) {
            return Err(AppError::Unauthorized);
        }
    }
    Ok(next.run(req).await)
}

/// Compara sem parar no primeiro byte diferente, para o tempo de resposta não revelar o token.
fn same_secret(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Ids de jogo só com letras minúsculas, números e hífen, como `snes-chrono-trigger`.
/// Isso impede que alguém use `../` para escrever fora da pasta de dados.
fn check_game_id(game_id: &str) -> Result<(), AppError> {
    let ok = !game_id.is_empty()
        && game_id.len() <= 200
        && game_id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if ok {
        Ok(())
    } else {
        Err(AppError::BadRequest("game_id inválido"))
    }
}

fn check_hash(hash: &str) -> Result<(), AppError> {
    if !hash.is_empty() && hash.len() <= 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err(AppError::BadRequest("hash inválido"))
    }
}

/// `save` ou `state`; o slot só com letras, números, ponto e hífen (`auto`, `1`, `slot-2`).
fn check_kind(kind: &str, slot: &str) -> Result<(), AppError> {
    if kind != "save" && kind != "state" {
        return Err(AppError::BadRequest("kind deve ser save ou state"));
    }
    let slot_ok = slot.len() <= 40
        && slot
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.' || c == '_');
    if slot_ok {
        Ok(())
    } else {
        Err(AppError::BadRequest("slot inválido"))
    }
}

/// Nome do arquivo sem pastas, para guardar e devolver como veio.
fn clean_file_name(name: &str) -> String {
    name.rsplit(['/', '\\']).next().unwrap_or("").chars().take(200).collect()
}

/// Motivo da versão, só entre os conhecidos.
fn clean_reason(reason: Option<&str>) -> &'static str {
    match reason {
        Some("offline") => "offline",
        Some("conflict") => "conflict",
        _ => "session",
    }
}

/// Linha da tabela `saves`, do jeito que o sqlx devolve.
#[derive(sqlx::FromRow)]
struct SaveRow {
    game_id: String,
    hash: String,
    parent_hash: Option<String>,
    size: i64,
    device: String,
    emulator: String,
    created_at: DateTime<Utc>,
    kind: String,
    slot: String,
    file_name: String,
    play_ms: Option<i64>,
    reason: String,
    title: Option<String>,
}

impl From<SaveRow> for SaveVersion {
    fn from(r: SaveRow) -> Self {
        SaveVersion {
            game_id: r.game_id,
            hash: r.hash,
            parent_hash: r.parent_hash,
            size: r.size,
            device: r.device,
            emulator: r.emulator,
            created_at: r.created_at,
            kind: r.kind,
            slot: r.slot,
            file_name: r.file_name,
            play_ms: r.play_ms,
            reason: r.reason,
            title: r.title.unwrap_or_default(),
        }
    }
}

const SELECT_SAVE: &str = "SELECT s.game_id, s.hash, s.parent_hash, s.size, s.device, s.emulator,
    s.created_at, s.kind, s.slot, s.file_name, s.play_ms, s.reason, g.title
    FROM saves s LEFT JOIN games g ON g.game_id = s.game_id";

async fn find_latest<'e, E>(
    db: E,
    game_id: &str,
    kind: &str,
    slot: &str,
) -> Result<Option<SaveVersion>, sqlx::Error>
where
    E: sqlx::PgExecutor<'e>,
{
    let row: Option<SaveRow> = sqlx::query_as(&format!(
        "{SELECT_SAVE} WHERE s.game_id = $1 AND s.kind = $2 AND s.slot = $3
         ORDER BY s.id DESC LIMIT 1"
    ))
    .bind(game_id)
    .bind(kind)
    .bind(slot)
    .fetch_optional(db)
    .await?;
    Ok(row.map(SaveVersion::from))
}

#[derive(Deserialize)]
struct KindParams {
    #[serde(default = "save_kind")]
    kind: String,
    #[serde(default)]
    slot: String,
}

fn save_kind() -> String {
    "save".into()
}

async fn latest_save(
    State(state): State<AppState>,
    Path(game_id): Path<String>,
    Query(p): Query<KindParams>,
) -> Result<Json<SaveVersion>, AppError> {
    check_game_id(&game_id)?;
    check_kind(&p.kind, &p.slot)?;
    match find_latest(&state.db, &game_id, &p.kind, &p.slot).await? {
        Some(save) => Ok(Json(save)),
        None => Err(AppError::NotFound),
    }
}

/// O mais recente de cada jogo, tipo e slot: o app usa para saber o que mudou sem perguntar
/// jogo por jogo, e o painel para listar tudo que está guardado.
async fn all_latest(State(state): State<AppState>) -> Result<Json<Vec<SaveVersion>>, AppError> {
    let rows: Vec<SaveRow> = sqlx::query_as(&format!(
        "SELECT DISTINCT ON (s.game_id, s.kind, s.slot) {}
         ORDER BY s.game_id, s.kind, s.slot, s.id DESC",
        SELECT_SAVE.trim_start_matches("SELECT ")
    ))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows.into_iter().map(SaveVersion::from).collect()))
}

#[derive(Deserialize)]
struct ListParams {
    kind: Option<String>,
}

/// Histórico do jogo, do mais novo para o mais antigo. Sem `kind`, vêm saves e states.
async fn list_saves(
    State(state): State<AppState>,
    Path(game_id): Path<String>,
    Query(p): Query<ListParams>,
) -> Result<Json<Vec<SaveVersion>>, AppError> {
    check_game_id(&game_id)?;
    if let Some(kind) = &p.kind {
        check_kind(kind, "")?;
    }
    let rows: Vec<SaveRow> = sqlx::query_as(&format!(
        "{SELECT_SAVE} WHERE s.game_id = $1 AND ($2::TEXT IS NULL OR s.kind = $2)
         ORDER BY s.id DESC"
    ))
    .bind(&game_id)
    .bind(&p.kind)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows.into_iter().map(SaveVersion::from).collect()))
}

#[derive(Deserialize)]
struct UploadParams {
    /// Hash do save em que este foi baseado. Vazio no primeiro envio.
    base_hash: Option<String>,
    device: String,
    emulator: String,
    #[serde(default = "save_kind")]
    kind: String,
    #[serde(default)]
    slot: String,
    #[serde(default)]
    file_name: String,
    play_ms: Option<i64>,
    #[serde(default)]
    reason: Option<String>,
    /// Nome e sistema do jogo, para o histórico e o painel.
    title: Option<String>,
    system: Option<String>,
}

/// Recebe o arquivo no corpo da requisição.
/// Save: só aceita se `base_hash` for o save atual do servidor (controle otimista); o anterior
/// fica no histórico. State: o novo substitui o do mesmo slot, sem conferir a base.
async fn upload_save(
    State(state): State<AppState>,
    Path(game_id): Path<String>,
    Query(params): Query<UploadParams>,
    body: Bytes,
) -> Result<Json<SaveVersion>, AppError> {
    check_game_id(&game_id)?;
    check_kind(&params.kind, &params.slot)?;
    if params.kind == "save" && !params.slot.is_empty() {
        return Err(AppError::BadRequest("save não tem slot"));
    }
    if body.is_empty() {
        return Err(AppError::BadRequest("arquivo vazio"));
    }
    let base_hash = params.base_hash.filter(|h| !h.is_empty());
    let hash = sha1_bytes(&body);

    let mut tx = state.db.begin().await?;
    // Lock por jogo: dois envios do mesmo jogo esperam um pelo outro.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(&game_id)
        .execute(&mut *tx)
        .await?;

    upsert_game(&mut tx, &game_id, params.title.as_deref(), params.system.as_deref()).await?;

    let current = find_latest(&mut *tx, &game_id, &params.kind, &params.slot).await?;
    if let Some(cur) = &current
        && cur.hash == hash
    {
        tx.commit().await?;
        return Ok(Json(cur.clone())); // mesmo arquivo: nada a fazer
    }
    if params.kind == "save" {
        let current_hash = current.as_ref().map(|s| s.hash.as_str());
        if current_hash != base_hash.as_deref() {
            // `current` só é None aqui se o cliente mandou um base_hash que não existe.
            return Err(match current {
                Some(cur) => AppError::Conflict(Box::new(cur)),
                None => AppError::NotFound,
            });
        }
    }

    // Grava o arquivo em data/saves/<jogo>/<hash>.
    let dir = state.data_dir.join("saves").join(&game_id);
    tokio::fs::create_dir_all(&dir).await?;
    write_file(&dir, &hash, &body).await?;

    let parent = if params.kind == "save" {
        base_hash
    } else {
        current.as_ref().map(|c| c.hash.clone())
    };
    let row = insert_version(
        &mut tx,
        NewVersion {
            game_id: &game_id,
            hash: &hash,
            parent_hash: parent.as_deref(),
            size: body.len() as i64,
            device: &params.device,
            emulator: &params.emulator,
            kind: &params.kind,
            slot: &params.slot,
            file_name: &clean_file_name(&params.file_name),
            play_ms: params.play_ms,
            reason: clean_reason(params.reason.as_deref()),
        },
    )
    .await?;
    let removed = prune(&mut tx, &game_id, &params.kind, &params.slot, state.keep_saves).await?;
    tx.commit().await?;
    remove_orphans(&state, &game_id, removed).await;

    tracing::info!(game_id, hash, kind = params.kind, device = params.device, "save recebido");
    Ok(Json(row))
}

/// Grava num arquivo temporário, espera chegar ao disco e só então troca. Uma queda no meio não
/// deixa um save cortado com o nome (o hash) de um inteiro.
async fn write_file(dir: &std::path::Path, hash: &str, body: &[u8]) -> std::io::Result<()> {
    use tokio::io::AsyncWriteExt;
    let tmp = dir.join(format!("{hash}.tmp"));
    let mut f = tokio::fs::File::create(&tmp).await?;
    f.write_all(body).await?;
    f.sync_all().await?;
    drop(f);
    tokio::fs::rename(&tmp, dir.join(hash)).await?;
    // O nome novo também precisa chegar ao disco.
    tokio::fs::File::open(dir).await?.sync_all().await
}

async fn upsert_game(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    game_id: &str,
    title: Option<&str>,
    system: Option<&str>,
) -> Result<(), sqlx::Error> {
    if title.is_none() && system.is_none() {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO games (game_id, title, system) VALUES ($1, COALESCE($2, ''), COALESCE($3, ''))
         ON CONFLICT (game_id) DO UPDATE SET
           title = COALESCE(NULLIF($2, ''), games.title),
           system = COALESCE(NULLIF($3, ''), games.system),
           updated_at = now()",
    )
    .bind(game_id)
    .bind(title)
    .bind(system)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

struct NewVersion<'a> {
    game_id: &'a str,
    hash: &'a str,
    parent_hash: Option<&'a str>,
    size: i64,
    device: &'a str,
    emulator: &'a str,
    kind: &'a str,
    slot: &'a str,
    file_name: &'a str,
    play_ms: Option<i64>,
    reason: &'a str,
}

async fn insert_version(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    v: NewVersion<'_>,
) -> Result<SaveVersion, sqlx::Error> {
    sqlx::query(
        "INSERT INTO saves (game_id, hash, parent_hash, size, device, emulator, kind, slot, file_name, play_ms, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
    )
    .bind(v.game_id)
    .bind(v.hash)
    .bind(v.parent_hash)
    .bind(v.size)
    .bind(v.device)
    .bind(v.emulator)
    .bind(v.kind)
    .bind(v.slot)
    .bind(v.file_name)
    .bind(v.play_ms)
    .bind(v.reason)
    .execute(&mut **tx)
    .await?;
    Ok(find_latest(&mut **tx, v.game_id, v.kind, v.slot)
        .await?
        .expect("a linha acabou de entrar"))
}

/// Saves: ficam as `keep` versões mais novas. States: só a mais nova de cada slot.
/// Devolve os hashes das linhas apagadas, para tirar os arquivos que ninguém mais usa.
async fn prune(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    game_id: &str,
    kind: &str,
    slot: &str,
    keep: i64,
) -> Result<Vec<String>, sqlx::Error> {
    let keep = if kind == "state" { 1 } else { keep.max(1) };
    let removed: Vec<(String,)> = sqlx::query_as(
        "DELETE FROM saves WHERE id IN (
           SELECT id FROM saves WHERE game_id = $1 AND kind = $2 AND slot = $3
           ORDER BY id DESC OFFSET $4)
         RETURNING hash",
    )
    .bind(game_id)
    .bind(kind)
    .bind(slot)
    .bind(keep)
    .fetch_all(&mut **tx)
    .await?;
    Ok(removed.into_iter().map(|(h,)| h).collect())
}

/// Apaga do disco os arquivos que nenhuma linha do jogo usa mais. Com a trava do jogo: um envio do
/// mesmo arquivo ao mesmo tempo espera, em vez de perder o arquivo que acabou de gravar.
async fn remove_orphans(state: &AppState, game_id: &str, hashes: Vec<String>) {
    if hashes.is_empty() {
        return;
    }
    if let Err(e) = remove_orphans_locked(state, game_id, hashes).await {
        tracing::warn!(game_id, "não limpei os saves antigos: {e}");
    }
}

async fn remove_orphans_locked(state: &AppState, game_id: &str, hashes: Vec<String>) -> Result<(), sqlx::Error> {
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(game_id)
        .execute(&mut *tx)
        .await?;
    for hash in hashes {
        let (used,): (bool,) = sqlx::query_as("SELECT EXISTS(SELECT 1 FROM saves WHERE game_id = $1 AND hash = $2)")
            .bind(game_id)
            .bind(&hash)
            .fetch_one(&mut *tx)
            .await?;
        if !used {
            let path = state.data_dir.join("saves").join(game_id).join(&hash);
            if let Err(e) = tokio::fs::remove_file(&path).await {
                tracing::warn!(?path, "não apaguei o save antigo: {e}");
            }
        }
    }
    tx.commit().await
}

#[derive(Deserialize)]
struct RestoreParams {
    device: String,
}

/// Histórico: volta um save antigo. Ele entra de novo como o mais novo (filho do atual), então
/// o que estava em uso continua no histórico e os outros aparelhos baixam a versão restaurada.
async fn restore_save(
    State(state): State<AppState>,
    Path((game_id, hash)): Path<(String, String)>,
    Query(p): Query<RestoreParams>,
) -> Result<Json<SaveVersion>, AppError> {
    check_game_id(&game_id)?;
    check_hash(&hash)?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(&game_id)
        .execute(&mut *tx)
        .await?;
    let old: Option<SaveRow> = sqlx::query_as(&format!(
        "{SELECT_SAVE} WHERE s.game_id = $1 AND s.hash = $2 AND s.kind = 'save'
         ORDER BY s.id DESC LIMIT 1"
    ))
    .bind(&game_id)
    .bind(&hash)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(old) = old else {
        return Err(AppError::NotFound);
    };
    let current = find_latest(&mut *tx, &game_id, "save", "").await?;
    if current.as_ref().is_some_and(|c| c.hash == hash) {
        tx.commit().await?;
        return Ok(Json(current.expect("conferido acima")));
    }
    let row = insert_version(
        &mut tx,
        NewVersion {
            game_id: &game_id,
            hash: &hash,
            parent_hash: current.as_ref().map(|c| c.hash.as_str()),
            size: old.size,
            device: &p.device,
            emulator: &old.emulator,
            kind: "save",
            slot: "",
            file_name: &old.file_name,
            play_ms: old.play_ms,
            reason: "restore",
        },
    )
    .await?;
    let removed = prune(&mut tx, &game_id, "save", "", state.keep_saves).await?;
    tx.commit().await?;
    remove_orphans(&state, &game_id, removed).await;
    tracing::info!(game_id, hash, "save restaurado do histórico");
    Ok(Json(row))
}

async fn download_save(
    State(state): State<AppState>,
    Path((game_id, hash)): Path<(String, String)>,
) -> Result<Vec<u8>, AppError> {
    check_game_id(&game_id)?;
    // O hash também vira nome de arquivo, então só aceitamos hexadecimal.
    check_hash(&hash)?;
    let path = state.data_dir.join("saves").join(&game_id).join(&hash);
    match tokio::fs::read(path).await {
        Ok(bytes) => Ok(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(AppError::NotFound),
        Err(e) => Err(e.into()),
    }
}

// ---------------------------------------------------------------- favoritos, coleções e tempo de jogo

#[derive(sqlx::FromRow, serde::Serialize, Deserialize)]
struct LibraryItem {
    id: String,
    item: serde_json::Value,
    /// Quando o aparelho mudou o item (ms desde 1970).
    at_ms: i64,
}

async fn all_library(db: &sqlx::PgPool) -> Result<Json<Vec<LibraryItem>>, AppError> {
    let rows = sqlx::query_as("SELECT id, item, at_ms FROM library_items ORDER BY id").fetch_all(db).await?;
    Ok(Json(rows))
}

async fn library(State(state): State<AppState>) -> Result<Json<Vec<LibraryItem>>, AppError> {
    all_library(&state.db).await
}

/// Recebe os itens que mudaram no aparelho e devolve a lista toda. Em cada item ganha a mudança
/// mais nova; uma hora no futuro (relógio adiantado) vira agora, senão ela ganharia para sempre.
async fn library_put(
    State(state): State<AppState>,
    Query(p): Query<WishParams>,
    Json(mut items): Json<Vec<LibraryItem>>,
) -> Result<Json<Vec<LibraryItem>>, AppError> {
    let now = Utc::now().timestamp_millis();
    // Sempre na mesma ordem: dois aparelhos mandando os mesmos itens trocados travariam um ao outro.
    items.sort_by(|a, b| a.id.cmp(&b.id));
    let mut tx = state.db.begin().await?;
    for i in items {
        let known = ["fav:", "coll:", "plays:"].iter().any(|k| i.id.starts_with(k));
        if !known {
            return Err(AppError::BadRequest("tipo de item desconhecido"));
        }
        check_wish_id(&i.id)?;
        sqlx::query(
            "INSERT INTO library_items (id, item, at_ms, device) VALUES ($1, $2, $3, $4)
             ON CONFLICT (id) DO UPDATE SET item = EXCLUDED.item, at_ms = EXCLUDED.at_ms, device = EXCLUDED.device
             WHERE library_items.at_ms <= EXCLUDED.at_ms",
        )
        .bind(&i.id)
        .bind(&i.item)
        .bind(i.at_ms.min(now))
        .bind(&p.device)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    all_library(&state.db).await
}

// ---------------------------------------------------------------- backup

/// O último backup, do jeito que o `backup.sh` anotou em `data/backup/`: quando deu certo pela
/// última vez e quando falhou. Os campos ficam nulos se ele nunca rodou.
async fn backup_status(State(state): State<AppState>) -> Json<serde_json::Value> {
    let read = async |name: &str| {
        let text = tokio::fs::read_to_string(state.data_dir.join("backup").join(name)).await.ok()?;
        text.trim().parse::<i64>().ok().map(|secs| secs * 1000)
    };
    Json(serde_json::json!({ "ok_ms": read("ok").await, "failed_ms": read("falhou").await }))
}

// ---------------------------------------------------------------- lista de desejos

/// Ids do catálogo, como `snes:1234`, `psx:chronocross` ou, sem IGDB, `snes:ōkami` (o id vem do
/// nome, que pode ter letras de qualquer alfabeto).
fn check_wish_id(id: &str) -> Result<(), AppError> {
    let ok = !id.is_empty()
        && id.len() <= 200
        && id.chars().all(|c| c.is_alphanumeric() || matches!(c, ':' | '-' | '_' | '.'));
    if ok { Ok(()) } else { Err(AppError::BadRequest("id inválido")) }
}

#[derive(sqlx::FromRow, serde::Serialize)]
struct Wish {
    id: String,
    item: serde_json::Value,
    device: String,
    added_at: DateTime<Utc>,
}

async fn wishlist(State(state): State<AppState>) -> Result<Json<Vec<Wish>>, AppError> {
    let rows: Vec<Wish> = sqlx::query_as("SELECT id, item, device, added_at FROM wishlist ORDER BY added_at DESC")
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
struct WishParams {
    #[serde(default)]
    device: String,
}

/// Põe (ou atualiza) um jogo na lista. O corpo é o JSON que o app mostra.
async fn wish_add(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(p): Query<WishParams>,
    Json(item): Json<serde_json::Value>,
) -> Result<Json<Wish>, AppError> {
    check_wish_id(&id)?;
    if item.to_string().len() > 16 * 1024 {
        return Err(AppError::BadRequest("item grande demais"));
    }
    let row: Wish = sqlx::query_as(
        "INSERT INTO wishlist (id, item, device) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET item = EXCLUDED.item
         RETURNING id, item, device, added_at",
    )
    .bind(&id)
    .bind(&item)
    .bind(&p.device)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(row))
}

async fn wish_remove(State(state): State<AppState>, Path(id): Path<String>) -> Result<&'static str, AppError> {
    check_wish_id(&id)?;
    sqlx::query("DELETE FROM wishlist WHERE id = $1").bind(&id).execute(&state.db).await?;
    Ok("ok")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_da_lista_de_desejos() {
        assert!(check_wish_id("snes:1234").is_ok());
        assert!(check_wish_id("snes:ōkami").is_ok());
        assert!(check_wish_id("gb:ポケット").is_ok());
        assert!(check_wish_id("").is_err());
        assert!(check_wish_id("snes:../x").is_err());
    }
}
