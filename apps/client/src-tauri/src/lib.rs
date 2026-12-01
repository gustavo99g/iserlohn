mod commands;
mod library;
mod scraper;
mod sources;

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
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Iserlohn");
}
