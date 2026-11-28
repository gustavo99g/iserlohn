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
    /// Senha das rotas de saves (`API_TOKEN`). Sem ela, o servidor só aceita a rede de casa.
    pub api_token: Option<String>,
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
        tracing::warn!("API_TOKEN vazio: qualquer um na rede pode ler e enviar saves");
    }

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
    };
    let app = routes::router(state);

    let listener = tokio::net::TcpListener::bind(&bind).await?;
    tracing::info!("iserlohn-server ouvindo em {bind}");
    axum::serve(listener, app).await?;
    Ok(())
}
