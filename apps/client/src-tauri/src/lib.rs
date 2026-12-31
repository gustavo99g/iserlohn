mod catalog;
mod commands;
mod library;
mod scraper;
mod sources;
mod sync;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_iserlohn::init())
        .invoke_handler(tauri::generate_handler![
            commands::ping_server,
            commands::find_saves,
            commands::game_saves,
            commands::upload_save,
            commands::launch_desktop,
            commands::list_dir,
            commands::scan_roms,
            commands::scan_library,
            commands::thumbnail,
            commands::scrape_game,
            commands::scrape_search,
            commands::cover_options,
            commands::set_cover,
            commands::clear_scraped,
            commands::ra_progress,
            commands::find_bios,
            sync::sync_before,
            sync::sync_after,
            sync::sync_resolve,
            sync::save_history,
            sync::restore_version,
            sync::sync_overview,
            sync::game_key,
            sync::game_keys,
            sync::library_sync,
            sync::backup_status,
            catalog::catalog,
            sync::wishlist_get,
            sync::wishlist_set,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Iserlohn");
}
