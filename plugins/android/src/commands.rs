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

#[command]
pub(crate) async fn haptic_tick<R: Runtime>(app: AppHandle<R>) -> Result<Haptic> {
    app.iserlohn().haptic_tick()
}
