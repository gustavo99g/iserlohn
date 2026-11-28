use crate::AppState;
use crate::error::AppError;
use axum::body::Bytes;
use axum::extract::{Path, Query, Request, State};
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::routing::get;
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use iserlohn_core::hash::sha1_bytes;
use iserlohn_core::models::SaveVersion;
use serde::Deserialize;

pub fn router(state: AppState) -> Router {
    // Tudo que mexe em saves passa pelo `require_token`; o /health fica aberto.
    let protected = Router::new()
        .route("/auth/check", get(health))
        .route("/games/{game_id}/saves", get(list_saves).post(upload_save))
        .route("/games/{game_id}/saves/latest", get(latest_save))
        .route("/games/{game_id}/saves/{hash}/file", get(download_save))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_token));

    Router::new()
        .route("/health", get(health))
        .merge(protected)
        .with_state(state)
}

async fn health() -> &'static str {
    "ok"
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
        && game_id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if ok {
        Ok(())
    } else {
        Err(AppError::BadRequest("game_id inválido"))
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
        }
    }
}

const SELECT_SAVE: &str =
    "SELECT game_id, hash, parent_hash, size, device, emulator, created_at FROM saves";

async fn find_latest<'e, E>(db: E, game_id: &str) -> Result<Option<SaveVersion>, sqlx::Error>
where
    E: sqlx::PgExecutor<'e>,
{
    let row: Option<SaveRow> = sqlx::query_as(&format!(
        "{SELECT_SAVE} WHERE game_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1"
    ))
    .bind(game_id)
    .fetch_optional(db)
    .await?;
    Ok(row.map(SaveVersion::from))
}

async fn latest_save(
    State(state): State<AppState>,
    Path(game_id): Path<String>,
) -> Result<Json<SaveVersion>, AppError> {
    check_game_id(&game_id)?;
    match find_latest(&state.db, &game_id).await? {
        Some(save) => Ok(Json(save)),
        None => Err(AppError::NotFound),
    }
}

async fn list_saves(
    State(state): State<AppState>,
    Path(game_id): Path<String>,
) -> Result<Json<Vec<SaveVersion>>, AppError> {
    check_game_id(&game_id)?;
    let rows: Vec<SaveRow> = sqlx::query_as(&format!(
        "{SELECT_SAVE} WHERE game_id = $1 ORDER BY created_at DESC, id DESC"
    ))
    .bind(&game_id)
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
}

/// Recebe o arquivo do save no corpo da requisição.
/// Só aceita se `base_hash` for o save atual do servidor (controle otimista).
async fn upload_save(
    State(state): State<AppState>,
    Path(game_id): Path<String>,
    Query(params): Query<UploadParams>,
    body: Bytes,
) -> Result<Json<SaveVersion>, AppError> {
    check_game_id(&game_id)?;
    let hash = sha1_bytes(&body);

    let mut tx = state.db.begin().await?;
    // Lock por jogo: dois envios do mesmo jogo esperam um pelo outro.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(&game_id)
        .execute(&mut *tx)
        .await?;

    let current = find_latest(&mut *tx, &game_id).await?;
    if let Some(cur) = &current
        && cur.hash == hash
    {
        return Ok(Json(cur.clone())); // mesmo arquivo: nada a fazer
    }
    let current_hash = current.as_ref().map(|s| s.hash.as_str());
    if current_hash != params.base_hash.as_deref() {
        // `current` só é None aqui se o cliente mandou um base_hash que não existe.
        return Err(match current {
            Some(cur) => AppError::Conflict(Box::new(cur)),
            None => AppError::NotFound,
        });
    }

    // Grava o arquivo em data/saves/<jogo>/<hash>.
    let dir = state.data_dir.join("saves").join(&game_id);
    tokio::fs::create_dir_all(&dir).await?;
    tokio::fs::write(dir.join(&hash), &body).await?;

    let row: SaveRow = sqlx::query_as(
        "INSERT INTO saves (game_id, hash, parent_hash, size, device, emulator)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING game_id, hash, parent_hash, size, device, emulator, created_at",
    )
    .bind(&game_id)
    .bind(&hash)
    .bind(&params.base_hash)
    .bind(body.len() as i64)
    .bind(&params.device)
    .bind(&params.emulator)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    tracing::info!(game_id, hash, device = params.device, "save recebido");
    Ok(Json(row.into()))
}

async fn download_save(
    State(state): State<AppState>,
    Path((game_id, hash)): Path<(String, String)>,
) -> Result<Vec<u8>, AppError> {
    check_game_id(&game_id)?;
    // O hash também vira nome de arquivo, então só aceitamos hexadecimal.
    if !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(AppError::BadRequest("hash inválido"));
    }
    let path = state.data_dir.join("saves").join(&game_id).join(&hash);
    match tokio::fs::read(path).await {
        Ok(bytes) => Ok(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(AppError::NotFound),
        Err(e) => Err(e.into()),
    }
}
