package app.iserlohn.plugin

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.SystemClock
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import androidx.core.content.FileProvider
import java.io.File
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.view.KeyEvent
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import kotlin.concurrent.thread

// Os nomes dos campos batem com o JSON que vem do Rust (camelCase).
@InvokeArg
class LaunchArgs {
    var packageName: String = "com.retroarch.aarch64"
    lateinit var romPath: String
    lateinit var core: String
    var closeOnExit: Boolean = false
}

// Abre qualquer emulador por intent. Os campos seguem o que o ES-DE usa em es_systems.xml.
@InvokeArg
class IntentArgs {
    lateinit var packageName: String
    /** Classe da activity; começando com "." vira "<pacote>.<classe>". Vazio: a activity principal. */
    var activity: String? = null
    var action: String? = null
    var category: String? = null
    /** URI passada em setData (por exemplo um content:// da ROM). */
    var data: String? = null
    /** Extras de texto, como "bootPath" do DuckStation. */
    var extras: Map<String, String>? = null
    /** Só para lembrar qual jogo está rodando (evento gameExited). */
    var romPath: String = ""
    /** Fecha o emulador quando o Iserlohn volta para a frente. */
    var closeOnExit: Boolean = false
}

@InvokeArg
class StorageArgs {
    var request: Boolean = false
}

private val KNOWN_EMULATORS = linkedMapOf(
    "com.retroarch.aarch64" to "RetroArch (64 bits)",
    "com.retroarch" to "RetroArch",
    "org.ppsspp.ppsspp" to "PPSSPP",
    "org.ppsspp.ppssppgold" to "PPSSPP Gold",
    "com.github.stenzek.duckstation" to "DuckStation",
    "com.armsx2" to "ARMSX2",
    "xyz.aethersx2.tturnip" to "NetherSX2",
    "xyz.aethersx2.android" to "NetherSX2",
    "org.dolphinemu.dolphinemu" to "Dolphin",
    "org.azahar_emu.azahar" to "Azahar",
    "dev.eden.eden_emulator" to "Eden",
    "come.nanodata.armsx2" to "ARMSX2",
    "com.armsx2.nightly" to "ARMSX2",
    "dev.legacy.eden_emulator" to "Eden",
    "xyz.aethersx2.cturnip" to "NetherSX2",
    "io.github.lime3ds.android" to "Azahar",
    "org.citron.citron_emu" to "Citron",
    "com.epsxe.ePSXe" to "ePSXe",
    "com.flycast.emulator" to "Flycast",
    "it.dbtecno.pizzaboypro" to "Pizza Boy GB",
    "it.dbtecno.pizzaboy" to "Pizza Boy GB",
    "it.dbtecno.pizzaboygbapro" to "Pizza Boy GBA",
    "it.dbtecno.pizzaboygba" to "Pizza Boy GBA",
    "io.recompiled.redream" to "Redream",
    "com.explusalpha.Snes9xPlus" to "Snes9x EX+",
    "org.devmiyax.yabasanshioro2.pro" to "Yaba Sanshiro 2",
    "org.devmiyax.yabasanshioro2" to "Yaba Sanshiro 2",
)

private const val PREFS = "iserlohn"
private const val KEY_ROM = "running_rom"
private const val KEY_STARTED = "running_started_at"
/** Quando o Iserlohn voltou para a frente, até o JavaScript receber o aviso. */
private const val KEY_ENDED = "running_ended_at"
/** O relógio que para enquanto o console dorme, no começo e no fim: o tempo jogado de verdade. */
private const val KEY_AWAKE = "running_awake_at"
private const val KEY_AWAKE_END = "running_awake_end"
/** Pacote do emulador a fechar quando o jogo acabar (só com a opção ligada). */
private const val KEY_CLOSE = "running_close_pkg"

@TauriPlugin
class IserlohnPlugin(private val activity: Activity) : Plugin(activity) {

    // O jogo em andamento fica salvo em SharedPreferences: se o Android matar o Iserlohn
    // enquanto o emulador roda, ainda sabemos qual jogo era quando ele voltar.
    private val prefs by lazy { activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }

    private var webView: WebView? = null

    override fun load(webView: WebView) {
        super.load(webView)
        this.webView = webView
        // Deixa o vídeo de prévia tocar com som sem um toque na tela antes (o controle não conta como toque).
        webView.settings.mediaPlaybackRequiresUserGesture = false
        // Plano B do controle: repassa os botões para o JavaScript.
        // Retorna false para a WebView continuar recebendo a tecla normalmente.
        webView.setOnKeyListener { _, keyCode, event ->
            if (KeyEvent.isGamepadButton(keyCode) || isDpad(keyCode)) {
                val data = JSObject()
                data.put("keyCode", keyCode)
                data.put("name", KeyEvent.keyCodeToString(keyCode))
                data.put("action", if (event.action == KeyEvent.ACTION_DOWN) "down" else "up")
                trigger("gamepadKey", data)
            }
            false
        }
    }

    private val vibrator: Vibrator? by lazy {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            activity.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    // Um "tique" curto e fraco, como o do DroidDeck ao trocar de aba.
    @Command
    fun hapticTick(invoke: Invoke) {
        val v = vibrator
        val ret = JSObject()
        if (v == null || !v.hasVibrator()) {
            ret.put("vibrated", false)
            invoke.resolve(ret)
            return
        }
        when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ->
                v.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK))
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ->
                v.vibrate(VibrationEffect.createOneShot(12, 60))
            else -> @Suppress("DEPRECATION") v.vibrate(12)
        }
        ret.put("vibrated", true)
        invoke.resolve(ret)
    }

    @Command
    fun launchRetroArch(invoke: Invoke) {
        val args = invoke.parseArgs(LaunchArgs::class.java)
        val pkg = args.packageName

        // Os mesmos extras que o ES-DE usa (es_find_rules.xml).
        val intent = Intent(Intent.ACTION_MAIN).apply {
            component = ComponentName(pkg, "com.retroarch.browser.retroactivity.RetroActivityFuture")
            putExtra("ROM", args.romPath)
            putExtra("LIBRETRO", "/data/data/$pkg/cores/${args.core}_libretro_android.so")
            putExtra("CONFIGFILE", "/storage/emulated/0/Android/data/$pkg/files/retroarch.cfg")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        }

        try {
            activity.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            invoke.reject("RetroArch não encontrado ($pkg)")
            return
        }

        val startedAt = System.currentTimeMillis()
        prefs.edit().putString(KEY_ROM, args.romPath).putLong(KEY_STARTED, startedAt).remove(KEY_ENDED)
            .putLong(KEY_AWAKE, SystemClock.uptimeMillis())
            .putString(KEY_CLOSE, if (args.closeOnExit) args.packageName else null).apply()

        val ret = JSObject()
        ret.put("startedAt", startedAt)
        invoke.resolve(ret)
    }

    /**
     * Troca os modelos pela ROM, como o ES-DE faz no es_systems.xml:
     * `{path}` caminho, `{file}` file://, `{saf}` URI do Storage Access Framework (%ROMSAF%, para
     * emuladores que já têm acesso à pasta dos jogos) e `{provider}` URI do FileProvider do Iserlohn
     * (%ROMPROVIDER%, com permissão de leitura dada ao emulador).
     */
    private fun expand(value: String, rom: String, pkg: String): String {
        if (!value.contains('{') || rom.isBlank()) return value
        var out = value.replace("{path}", rom).replace("{file}", Uri.fromFile(File(rom)).toString())
        if (out.contains("{saf}")) out = out.replace("{saf}", safUri(rom, pkg))
        if (out.contains("{provider}")) {
            val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.iserlohn.roms", File(rom))
            out = out.replace("{provider}", uri.toString())
        }
        return out
    }

    /** `/storage/emulated/0/x/y` -> `primary:x/y`; `/storage/ABCD-1234/x` -> `ABCD-1234:x`. */
    private fun docIdOf(path: String): String? {
        val m = Regex("^/storage/([^/]+)/(.*)$").find(path)
        return when {
            path.startsWith("/storage/emulated/0/") -> "primary:" + path.removePrefix("/storage/emulated/0/")
            m != null -> m.groupValues[1] + ":" + m.groupValues[2]
            else -> null
        }
    }

    /**
     * URI do documento dentro de uma árvore (`.../tree/<pasta>/document/<arquivo>`). O emulador lê
     * pela permissão que ele tem na pasta dos jogos, e essa permissão só vale para URIs com a árvore
     * igual à pasta liberada; um URI de documento solto não é coberto e o emulador diz que o arquivo
     * não existe. Então procura, da pasta da ROM para cima, a pasta que o emulador (`pkg`) liberou.
     * Sem achar, usa a pasta da ROM.
     */
    private fun safUri(rom: String, pkg: String): String {
        val auth = "com.android.externalstorage.documents"
        val docId = docIdOf(rom) ?: return Uri.fromFile(File(rom)).toString()
        val uid = try {
            activity.packageManager.getApplicationInfo(pkg, 0).uid
        } catch (e: Exception) {
            -1
        }
        var dir = File(rom).parentFile
        var fallback: Uri? = null
        while (dir != null) {
            val dirId = docIdOf(dir.path) ?: break
            val uri = DocumentsContract.buildDocumentUriUsingTree(DocumentsContract.buildTreeDocumentUri(auth, dirId), docId)
            if (fallback == null) fallback = uri
            if (uid >= 0) {
                val ok = try {
                    activity.checkUriPermission(uri, -1, uid, Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED
                } catch (e: Exception) {
                    false
                }
                if (ok) return uri.toString()
            }
            dir = dir.parentFile
        }
        return (fallback ?: DocumentsContract.buildDocumentUri(auth, docId)).toString()
    }

    @Command
    fun launchIntent(invoke: Invoke) {
        val args = invoke.parseArgs(IntentArgs::class.java)
        val pkg = args.packageName
        // Sem pacote: só abre o endereço (página do emulador, loja de apps).
        if (pkg.isBlank()) {
            val url = args.data ?: return invoke.reject("nada para abrir")
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (e: ActivityNotFoundException) {
                return invoke.reject("Nenhum app abre $url")
            }
            val ret = JSObject()
            ret.put("startedAt", System.currentTimeMillis())
            invoke.resolve(ret)
            return
        }
        val intent: Intent = if (args.activity.isNullOrBlank() && !args.action.isNullOrBlank()) {
            // Sem activity, mas com ação (VIEW): o Android escolhe a activity do pacote que abre o arquivo.
            Intent(args.action).setPackage(pkg)
        } else if (args.activity.isNullOrBlank()) {
            activity.packageManager.getLaunchIntentForPackage(pkg)
                ?: return invoke.reject("$pkg não está instalado")
        } else {
            val cls = if (args.activity!!.startsWith(".")) pkg + args.activity else args.activity!!
            Intent(args.action ?: Intent.ACTION_MAIN).setComponent(ComponentName(pkg, cls))
        }
        if (!args.action.isNullOrBlank()) intent.action = args.action
        if (!args.category.isNullOrBlank()) intent.addCategory(args.category)
        val rom = args.romPath
        try {
            args.data?.takeIf { it.isNotBlank() }?.let {
                val uri = Uri.parse(expand(it, rom, pkg))
                intent.data = uri
                // Só dá para repassar permissão do que é nosso ({provider}). Num {saf}, o emulador
                // usa o acesso que ele mesmo tem à pasta dos jogos; pedir a permissão aqui derruba a intent.
                if (uri.authority == "${activity.packageName}.iserlohn.roms") {
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                }
            }
            args.extras?.forEach { (k, v) -> intent.putExtra(k, expand(v, rom, pkg)) }
        } catch (e: IllegalArgumentException) {
            // FileProvider recusa caminhos fora das pastas configuradas.
            return invoke.reject("Não deu para passar a ROM ao emulador: ${e.message}")
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)

        try {
            activity.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            invoke.reject("Activity não encontrada em $pkg: ${e.message}")
            return
        } catch (e: SecurityException) {
            invoke.reject("O Android bloqueou a abertura: ${e.message}")
            return
        }

        val startedAt = System.currentTimeMillis()
        prefs.edit().putString(KEY_ROM, args.romPath).putLong(KEY_STARTED, startedAt).remove(KEY_ENDED)
            .putLong(KEY_AWAKE, SystemClock.uptimeMillis())
            .putString(KEY_CLOSE, if (args.closeOnExit) pkg else null).apply()
        val ret = JSObject()
        ret.put("startedAt", startedAt)
        invoke.resolve(ret)
    }

    // Memória interna e cartões SD, com o caminho de cada um (o SD é /storage/XXXX-XXXX).
    @Command
    fun listVolumes(invoke: Invoke) {
        val sm = activity.getSystemService(Context.STORAGE_SERVICE) as StorageManager
        val list = JSArray()
        for (v in sm.storageVolumes) {
            val path: String? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                v.directory?.absolutePath
            } else {
                try {
                    v.javaClass.getMethod("getPath").invoke(v) as? String
                } catch (e: Exception) {
                    null
                }
            }
            val item = JSObject()
            item.put("uuid", v.uuid ?: "primary")
            item.put("description", v.getDescription(activity))
            item.put("path", path ?: "")
            item.put("removable", v.isRemovable)
            item.put("primary", v.isPrimary)
            item.put("state", v.state)
            list.put(item)
        }
        val ret = JSObject()
        ret.put("volumes", list)
        invoke.resolve(ret)
    }

    // Chamado sempre que o Iserlohn volta ao primeiro plano. Se havia um jogo rodando,
    // o usuário saiu do emulador: avisamos o JavaScript com o evento "gameExited".
    override fun onResume(activity: AppCompatActivity) {
        super.onResume(activity)
        webView?.onResume()
        appState(true)
        if (prefs.getString(KEY_ROM, null) == null) return
        // A hora da volta fica guardada junto: se o JavaScript ainda não está ouvindo, a sessão
        // termina aqui, e não quando ele carregar.
        if (!prefs.contains(KEY_ENDED)) markEnd()
        deliverExit()
    }

    private fun markEnd() {
        prefs.edit().putLong(KEY_ENDED, System.currentTimeMillis())
            .putLong(KEY_AWAKE_END, SystemClock.uptimeMillis()).apply()
    }

    /**
     * Avisa o JavaScript que o jogo acabou. Quando o Android mata o Iserlohn durante o jogo, ele
     * volta do zero e o `onResume` roda antes de a página carregar: sem ninguém ouvindo, o aviso
     * se perderia (e com ele o tempo da sessão e o envio do save). Então ele só sai da memória
     * depois de ter quem ouça; `registerListener` chama de novo quando a página carrega.
     */
    private fun deliverExit() {
        val rom = prefs.getString(KEY_ROM, null) ?: return
        if (!prefs.contains(KEY_ENDED) || !hasListener("gameExited")) return
        val startedAt = prefs.getLong(KEY_STARTED, 0L)
        val endedAt = prefs.getLong(KEY_ENDED, 0L)
        val close = prefs.getString(KEY_CLOSE, null)
        // Tempo com o console acordado: bloquear a tela no meio do jogo e voltar no dia seguinte não
        // conta a noite. Se o console reiniciou, esse relógio recomeçou do zero: vale a hora.
        val wall = maxOf(0L, endedAt - startedAt)
        val awake = prefs.getLong(KEY_AWAKE_END, 0L) - prefs.getLong(KEY_AWAKE, Long.MAX_VALUE)
        val duration = if (awake in 0L..wall) awake else wall
        prefs.edit().remove(KEY_ROM).remove(KEY_STARTED).remove(KEY_ENDED).remove(KEY_CLOSE)
            .remove(KEY_AWAKE).remove(KEY_AWAKE_END).apply()
        // O jogo acabou: fecha o emulador, que senão fica aberto em segundo plano. Espera uns
        // segundos para ele terminar de gravar o que grava ao sair da frente (onStop).
        if (!close.isNullOrBlank()) {
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                try {
                    val am = activity.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
                    am.killBackgroundProcesses(close)
                } catch (e: Exception) {
                    // Sem a permissão ou o emulador voltou para a frente: deixa aberto.
                }
            }, 3000)
        }

        val data = JSObject()
        data.put("romPath", rom)
        data.put("startedAt", startedAt)
        data.put("endedAt", endedAt)
        data.put("durationMs", duration)
        trigger("gameExited", data)
    }

    @Command
    override fun registerListener(invoke: Invoke) {
        super.registerListener(invoke)
        // A página só registra com o Iserlohn na frente. Se o onResume veio antes de o plugin
        // carregar, a hora da volta ainda não foi guardada.
        if (hasListener("gameExited")) {
            if (prefs.getString(KEY_ROM, null) != null && !prefs.contains(KEY_ENDED)) {
                markEnd()
            }
            deliverExit()
        }
    }

    // Tela bloqueada, outro app na frente ou emulador aberto. A WebView nem sempre avisa o
    // JavaScript (o `visibilitychange` falha ao bloquear o console), então avisamos daqui.
    override fun onPause(activity: AppCompatActivity) {
        super.onPause(activity)
        // Para qualquer vídeo ou som já, pelo lado nativo: com a tela bloqueada o JavaScript
        // pode demorar a rodar, e o aviso "appState" chegaria tarde.
        webView?.evaluateJavascript(
            "document.querySelectorAll('video,audio').forEach(function(m){m.pause();m.muted=true;})", null
        )
        webView?.onPause()
        appState(false)
    }

    private fun appState(active: Boolean) {
        val data = JSObject()
        data.put("active", active)
        trigger("appState", data)
    }

    @Command
    fun listEmulators(invoke: Invoke) {
        val pm = activity.packageManager
        val list = JSArray()
        for ((pkg, name) in KNOWN_EMULATORS) {
            try {
                val info = pm.getPackageInfo(pkg, 0)
                val item = JSObject()
                item.put("packageName", pkg)
                item.put("name", name)
                item.put("version", info.versionName ?: "")
                list.put(item)
            } catch (e: PackageManager.NameNotFoundException) {
                // não instalado
            }
        }
        val ret = JSObject()
        ret.put("emulators", list)
        invoke.resolve(ret)
    }

    // Todos os apps com ícone na gaveta que não vêm de fábrica, em ordem alfabética.
    // Fora da thread da tela: ler o nome de cada app abre o pacote dele, e isto roda toda vez que o
    // Iserlohn volta para a frente.
    @Command
    fun listInstalledApps(invoke: Invoke) {
        thread {
            try {
                invoke.resolve(installedApps())
            } catch (e: Exception) {
                invoke.reject("não li os apps instalados: ${e.message}")
            }
        }
    }

    private fun installedApps(): JSObject {
        val pm = activity.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        @Suppress("DEPRECATION")
        val apps = pm.queryIntentActivities(launcher, 0)
            .map { it.activityInfo.applicationInfo }
            .filter { it.flags and ApplicationInfo.FLAG_SYSTEM == 0 }
            .distinctBy { it.packageName }
            .map { it to pm.getApplicationLabel(it).toString() }
            .sortedBy { (_, label) -> label.lowercase() }
        val list = JSArray()
        for ((app, label) in apps) {
            val item = JSObject()
            item.put("packageName", app.packageName)
            item.put("name", label)
            val version = try {
                pm.getPackageInfo(app.packageName, 0).versionName ?: ""
            } catch (e: PackageManager.NameNotFoundException) {
                ""
            }
            item.put("version", version)
            list.put(item)
        }
        val ret = JSObject()
        ret.put("emulators", list)
        return ret
    }

    @Command
    fun storageAccess(invoke: Invoke) {
        val args = invoke.parseArgs(StorageArgs::class.java)
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            true // Android 10 ou anterior: basta a permissão do manifesto
        }
        if (!granted && args.request && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val intent = Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:${activity.packageName}")
            )
            activity.startActivity(intent)
        }
        val ret = JSObject()
        ret.put("granted", granted)
        invoke.resolve(ret)
    }

    private fun isDpad(keyCode: Int) = keyCode in listOf(
        KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
        KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_CENTER,
    )
}
