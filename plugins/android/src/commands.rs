use tauri::{AppHandle, Runtime, command};

use crate::models::*;
use crate::{IserlohnExt, Result};

#[command]
pub(crate) async fn launch_retroarch<R: Runtime>(
    app: AppHandle<R>,
    payload: LaunchRequest,
) -> Result<LaunchResponse> {
    app.iserlohn().launch_retroarch(payload)
}

#[command]
pub(crate) async fn list_emulators<R: Runtime>(app: AppHandle<R>) -> Result<EmulatorList> {
    app.iserlohn().list_emulators()
}

#[command]
pub(crate) async fn storage_access<R: Runtime>(
    app: AppHandle<R>,
    payload: StorageAccessRequest,
) -> Result<StorageAccess> {
    app.iserlohn().storage_access(payload)
}

/// Todos os apps instalados pelo usuário (para descobrir o nome do pacote de um emulador).
#[command]
pub(crate) async fn list_installed_apps<R: Runtime>(app: AppHandle<R>) -> Result<EmulatorList> {
    app.iserlohn().list_installed_apps()
}

#[command]
pub(crate) async fn haptic_tick<R: Runtime>(app: AppHandle<R>) -> Result<Haptic> {
    app.iserlohn().haptic_tick()
}

#[command]
pub(crate) async fn launch_intent<R: Runtime>(
    app: AppHandle<R>,
    payload: IntentRequest,
) -> Result<LaunchResponse> {
    app.iserlohn().launch_intent(payload)
}

/// Memória interna e cartões SD, com o caminho de cada um.
#[command]
pub(crate) async fn list_volumes<R: Runtime>(app: AppHandle<R>) -> Result<VolumeList> {
    app.iserlohn().list_volumes()
}
