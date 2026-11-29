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
use desktop::Iserlohn;
#[cfg(mobile)]
use mobile::Iserlohn;

/// Dá acesso ao plugin a partir de qualquer coisa que tenha o `AppHandle`: `app.iserlohn()`.
pub trait IserlohnExt<R: Runtime> {
    fn iserlohn(&self) -> &Iserlohn<R>;
}

impl<R: Runtime, T: Manager<R>> IserlohnExt<R> for T {
    fn iserlohn(&self) -> &Iserlohn<R> {
        self.state::<Iserlohn<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("iserlohn")
        .invoke_handler(tauri::generate_handler![
            commands::launch_retroarch,
            commands::list_emulators,
            commands::storage_access,
            commands::haptic_tick,
            commands::list_installed_apps,
            commands::launch_intent,
            commands::list_volumes,
        ])
        .setup(|app, api| {
            #[cfg(mobile)]
            let iserlohn = mobile::init(app, api)?;
            #[cfg(desktop)]
            let iserlohn = desktop::init(app, api)?;
            app.manage(iserlohn);
            Ok(())
        })
        .build()
}
