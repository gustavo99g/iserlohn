// Cada comando listado aqui ganha uma permissão `allow-<comando>` gerada automaticamente.
const COMMANDS: &[&str] = &[
    "launch_retroarch",
    "list_emulators",
    "storage_access",
    "haptic_tick",
    "list_installed_apps",
    "launch_intent",
    "list_volumes",
    // Necessários para o JavaScript ouvir os eventos do Kotlin (addPluginListener).
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
