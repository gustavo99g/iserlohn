use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use iserlohn_core::models::SaveVersion;

/// Erros que uma rota pode devolver. Cada um vira uma resposta HTTP.
pub enum AppError {
    BadRequest(&'static str),
    NotFound,
    /// Token ausente ou errado.
    Unauthorized,
    /// O `base_hash` enviado não é o save atual. Devolve o save atual.
    Conflict(Box<SaveVersion>),
    Internal(anyhow::Error),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        match self {
            AppError::BadRequest(msg) => (StatusCode::BAD_REQUEST, msg).into_response(),
            AppError::NotFound => StatusCode::NOT_FOUND.into_response(),
            AppError::Unauthorized => (StatusCode::UNAUTHORIZED, "token inválido").into_response(),
            AppError::Conflict(current) => (StatusCode::CONFLICT, Json(current)).into_response(),
            AppError::Internal(err) => {
                tracing::error!("{err:#}");
                (StatusCode::INTERNAL_SERVER_ERROR, "erro interno").into_response()
            }
        }
    }
}

/// Permite usar `?` em qualquer erro (sqlx, io...) dentro das rotas.
impl<E: Into<anyhow::Error>> From<E> for AppError {
    fn from(err: E) -> Self {
        AppError::Internal(err.into())
    }
}
