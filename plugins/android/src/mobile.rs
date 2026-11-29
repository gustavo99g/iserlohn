use serde::de::DeserializeOwned;
use tauri::{
    AppHandle, Runtime,
    plugin::{PluginApi, PluginHandle},
};

use crate::models::*;

/// Registra a classe Kotlin `app.iserlohn.plugin.IserlohnPlugin`.
pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> crate::Result<Iserlohn<R>> {
    let handle = api.register_android_plugin("app.iserlohn.plugin", "IserlohnPlugin")?;
    Ok(Iserlohn(handle))
}

pub struct Iserlohn<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> Iserlohn<R> {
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

    pub fn list_installed_apps(&self) -> crate::Result<EmulatorList> {
        Ok(self.0.run_mobile_plugin("listInstalledApps", ())?)
    }

    /// Um toque curto do motor de vibração, para a navegação por foco.
    pub fn haptic_tick(&self) -> crate::Result<Haptic> {
        Ok(self.0.run_mobile_plugin("hapticTick", ())?)
    }

    pub fn launch_intent(&self, payload: IntentRequest) -> crate::Result<LaunchResponse> {
        Ok(self.0.run_mobile_plugin("launchIntent", payload)?)
    }

    pub fn list_volumes(&self) -> crate::Result<VolumeList> {
        Ok(self.0.run_mobile_plugin("listVolumes", ())?)
    }
}
