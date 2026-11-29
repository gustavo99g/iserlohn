//! No desktop não há intents: o app lança o emulador como processo (veja o client).
use serde::de::DeserializeOwned;
use tauri::{AppHandle, Runtime, plugin::PluginApi};

use crate::Error;
use crate::models::*;

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> crate::Result<Iserlohn<R>> {
    Ok(Iserlohn(app.clone()))
}

pub struct Iserlohn<R: Runtime>(#[allow(dead_code)] AppHandle<R>);

impl<R: Runtime> Iserlohn<R> {
    pub fn launch_retroarch(&self, _payload: LaunchRequest) -> crate::Result<LaunchResponse> {
        Err(Error::AndroidOnly)
    }

    pub fn list_emulators(&self) -> crate::Result<EmulatorList> {
        Ok(EmulatorList::default())
    }

    pub fn storage_access(&self, _payload: StorageAccessRequest) -> crate::Result<StorageAccess> {
        Ok(StorageAccess { granted: true })
    }

    pub fn list_installed_apps(&self) -> crate::Result<EmulatorList> {
        Ok(EmulatorList::default())
    }

    /// No desktop não há motor de vibração: responde sem vibrar.
    pub fn haptic_tick(&self) -> crate::Result<Haptic> {
        Ok(Haptic { vibrated: false })
    }

    pub fn launch_intent(&self, _payload: IntentRequest) -> crate::Result<LaunchResponse> {
        Err(Error::AndroidOnly)
    }

    /// No desktop não há volumes do Android.
    pub fn list_volumes(&self) -> crate::Result<VolumeList> {
        Ok(VolumeList::default())
    }
}
