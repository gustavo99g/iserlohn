//! Plugin do Tauri que conversa com o Android pelo Kotlin.
use tauri::{
    Manager, Runtime,
    plugin::{Builder, TauriPlugin},
};

mod commands;
mod error;
mod models;

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

pub use error::{Error, Result};
pub use models::*;

#[cfg(desktop)]
use desktop::Dusty;
#[cfg(mobile)]
use mobile::Dusty;

/// Dá acesso ao plugin a partir de qualquer coisa que tenha o `AppHandle`: `app.dusty()`.
pub trait DustyExt<R: Runtime> {
    fn dusty(&self) -> &Dusty<R>;
}

impl<R: Runtime, T: Manager<R>> DustyExt<R> for T {
    fn dusty(&self) -> &Dusty<R> {
        self.state::<Dusty<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("dusty")
        .invoke_handler(tauri::generate_handler![
            commands::launch_retroarch,
            commands::list_emulators,
            commands::storage_access,
        ])
        .setup(|app, api| {
            #[cfg(mobile)]
            let dusty = mobile::init(app, api)?;
            #[cfg(desktop)]
            let dusty = desktop::init(app, api)?;
            app.manage(dusty);
            Ok(())
        })
        .build()
}
