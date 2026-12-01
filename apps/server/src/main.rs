mod error;
mod routes;

use anyhow::Context;
use sqlx::postgres::PgPoolOptions;
use std::path::PathBuf;

/// Estado compartilhado por todas as rotas.
#[derive(Clone)]
pub struct AppState {
    pub db: sqlx::PgPool,
    pub data_dir: PathBuf,
    /// Senha das rotas de saves (`API_TOKEN`). Vazia, qualquer um na rede entra.
    pub api_token: Option<String>,
    /// Quantas versões de cada save ficam no histórico (`SAVE_HISTORY`, padrão 10).
    pub keep_saves: i64,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "iserlohn_server=info".into()),
        )
        .init();

    let database_url = std::env::var("DATABASE_URL").context("defina DATABASE_URL")?;
    let data_dir = PathBuf::from(std::env::var("DATA_DIR").unwrap_or_else(|_| "./data".into()));
    let bind = std::env::var("BIND").unwrap_or_else(|_| "0.0.0.0:8080".into());
    let api_token = std::env::var("API_TOKEN").ok().filter(|t| !t.is_empty());
    if api_token.is_none() {
        // Na VPS o token é obrigatório. Sem ele, só sobe com ALLOW_NO_TOKEN=1 (testes locais).
        if std::env::var("ALLOW_NO_TOKEN").as_deref() != Ok("1") {
            anyhow::bail!("defina API_TOKEN (ou ALLOW_NO_TOKEN=1 para testar sem senha)");
        }
        tracing::warn!("API_TOKEN vazio: qualquer um na rede pode ler e enviar saves");
    }

    let keep_saves = std::env::var("SAVE_HISTORY")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(10);

    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&database_url)
        .await
        .context("não consegui conectar no Postgres")?;

    // Aplica os arquivos de migrations/ que ainda não rodaram.
    sqlx::migrate!("./migrations").run(&db).await?;

    let state = AppState {
        db,
        data_dir,
        api_token,
        keep_saves,
    };
    let app = routes::router(state);

    let listener = tokio::net::TcpListener::bind(&bind).await?;
    tracing::info!("iserlohn-server ouvindo em {bind}");
    axum::serve(listener, app).await?;
    Ok(())
}
