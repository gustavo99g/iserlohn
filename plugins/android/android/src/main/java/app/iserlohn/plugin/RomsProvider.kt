package app.iserlohn.plugin

import androidx.core.content.FileProvider

/**
 * FileProvider próprio para entregar a ROM aos emuladores (`{provider}`).
 * Uma classe só nossa porque o app do Tauri já declara o `androidx.core.content.FileProvider`,
 * e duas declarações da mesma classe brigam no manifest merger.
 */
class RomsProvider : FileProvider()
