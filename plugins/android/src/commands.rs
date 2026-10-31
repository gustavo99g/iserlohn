use tauri::{AppHandle, Runtime, command};

use crate::models::*;
use crate::{DustyExt, Result};

#[command]
pub(crate) async fn launch_retroarch<R: Runtime>(
    app: AppHandle<R>,
    payload: LaunchRequest,
) -> Result<LaunchResponse> {
    app.dusty().launch_retroarch(payload)
}

#[command]
pub(crate) async fn list_emulators<R: Runtime>(app: AppHandle<R>) -> Result<EmulatorList> {
    app.dusty().list_emulators()
}

#[command]
pub(crate) async fn storage_access<R: Runtime>(
    app: AppHandle<R>,
    payload: StorageAccessRequest,
) -> Result<StorageAccess> {
    app.dusty().storage_access(payload)
}
