use serde::de::DeserializeOwned;
use tauri::{
    AppHandle, Runtime,
    plugin::{PluginApi, PluginHandle},
};

use crate::models::*;

/// Registra a classe Kotlin `app.dusty.plugin.DustyPlugin`.
pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> crate::Result<Dusty<R>> {
    let handle = api.register_android_plugin("app.dusty.plugin", "DustyPlugin")?;
    Ok(Dusty(handle))
}

pub struct Dusty<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> Dusty<R> {
    /// `run_mobile_plugin("launchRetroArch", ...)` chama o método `@Command fun launchRetroArch` no Kotlin.
    pub fn launch_retroarch(&self, payload: LaunchRequest) -> crate::Result<LaunchResponse> {
        Ok(self.0.run_mobile_plugin("launchRetroArch", payload)?)
    }

    pub fn list_emulators(&self) -> crate::Result<EmulatorList> {
        Ok(self.0.run_mobile_plugin("listEmulators", ())?)
    }

    pub fn storage_access(&self, payload: StorageAccessRequest) -> crate::Result<StorageAccess> {
        Ok(self.0.run_mobile_plugin("storageAccess", payload)?)
    }
}
