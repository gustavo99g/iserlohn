import { useEffect, useState } from "react";
import * as api from "./api";
import { GamepadTester } from "./GamepadTester";
import { SdTest } from "./SdTest";
import { useStored } from "./useStored";
import { useFocusHaptics } from "./useFocusHaptics";

/** "Chrono Trigger (USA).sfc" + "snes" -> "snes-chrono-trigger-usa" */
function gameIdFrom(system: string, romPath: string) {
  const file = romPath.split(/[\\/]/).pop() ?? romPath; // aceita / e \ (Windows)
  const stem = file.replace(/\.[^.]+$/, "");
  const slug = stem
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "") // tira acentos
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${system}-${slug}`;
}

export function Debug({ onClose }: { onClose: () => void }) {
  const [server, setServer] = useStored("server", "http://iserlohn:8080");
  const [token, setToken] = useStored("token", "");
  const [device, setDevice] = useStored("device", api.isAndroid ? "odin3" : "pc");
  const [system, setSystem] = useStored("system", "snes");
  const [core, setCore] = useStored("core", "snes9x");
  const [romPath, setRomPath] = useStored("romPath", "/storage/emulated/0/ROMs/snes/");
  const [raPackage, setRaPackage] = useStored("raPackage", "com.retroarch.aarch64");
  const [raDesktop, setRaDesktop] = useStored("raDesktop", "retroarch");
  const [coreDesktop, setCoreDesktop] = useStored("coreDesktop", "");
  const [haptics, setHaptics] = useStored("haptics", "on");
  useFocusHaptics(haptics === "on");

  const [status, setStatus] = useState("");
  const [emulators, setEmulators] = useState<api.Emulator[]>([]);
  const [installed, setInstalled] = useState<api.Emulator[]>([]);
  const [lastExit, setLastExit] = useState<string>("");
  const [saves, setSaves] = useState<api.FoundSave[]>([]);

  const gameId = gameIdFrom(system, romPath);
  const baseKey = `base:${gameId}`;

  const run = async (label: string, fn: () => Promise<string>) => {
    setStatus(`${label}...`);
    try {
      setStatus(`${label}: ${await fn()}`);
    } catch (e) {
      setStatus(`${label} falhou: ${e}`);
    }
  };

  const afterGame = async (durationMs: number) => {
    setLastExit(`${(durationMs / 1000).toFixed(0)} s`);
    setSaves(await api.findSaves(romPath));
  };

  // Android: o Kotlin avisa quando o usuário volta do RetroArch.
  useEffect(() => {
    if (!api.isAndroid) return;
    const listener = api.onGameExited((e) => {
      afterGame(e.durationMs);
    });
    return () => {
      listener.then((l) => l.unregister()).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [romPath]);

  const play = () =>
    run("Jogar", async () => {
      if (api.isAndroid) {
        await api.launchRetroArch(raPackage, romPath, core);
        return "RetroArch aberto, esperando você sair";
      }
      const s = await api.launchDesktop(raDesktop, coreDesktop, romPath);
      await afterGame(s.durationMs);
      return `RetroArch fechou (código ${s.exitCode})`;
    });

  const searchSaves = () =>
    run("Procurar save", async () => {
      const found = await api.findSaves(romPath);
      setSaves(found);
      return `${found.length} encontrado(s)`;
    });

  const upload = (save: api.FoundSave) =>
    run("Enviar save", async () => {
      const base = localStorage.getItem(baseKey);
      const out = await api.uploadSave({
        server,
        token,
        gameId,
        savePath: save.path,
        baseHash: base,
        device,
        emulator: `retroarch-${core}`,
      });
      if (out.status === "uploaded") {
        localStorage.setItem(baseKey, out.save.hash);
        return `enviado, hash ${out.save.hash.slice(0, 10)}`;
      }
      return `CONFLITO: o servidor tem ${out.current.hash.slice(0, 10)} de ${out.current.device}`;
    });

  return (
    <main>
      <span className="eyebrow">Ferramentas de teste</span>
      <h1>Iserlohn</h1>
      <button className="primary" onClick={onClose}>
        Voltar à biblioteca
      </button>
      <p className="status">{status || "Pronto."}</p>

      {api.isAndroid && <SdTest />}

      <section>
        <h2>Servidor</h2>
        <label>
          URL <input value={server} onChange={(e) => setServer(e.target.value)} />
        </label>
        <label>
          Token <input type="password" value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        <label>
          Nome do aparelho <input value={device} onChange={(e) => setDevice(e.target.value)} />
        </label>
        <button onClick={() => run("Servidor", () => api.pingServer(server, token))}>Testar conexão</button>
      </section>

      {api.isAndroid && (
        <section>
          <h2>Android</h2>
          <button onClick={() => setHaptics(haptics === "on" ? "off" : "on")}>
            Vibração ao navegar: {haptics === "on" ? "ligada" : "desligada"}
          </button>
          <button
            onClick={() =>
              run("Acesso aos arquivos", async () =>
                (await api.storageAccess(true)) ? "liberado" : "abra a tela e libere o Iserlohn",
              )
            }
          >
            Acesso a todos os arquivos
          </button>
          <button
            onClick={() =>
              run("Emuladores", async () => {
                const list = await api.listEmulators();
                setEmulators(list);
                return `${list.length} encontrado(s)`;
              })
            }
          >
            Listar emuladores
          </button>
          <ul>
            {emulators.map((e) => (
              <li key={e.packageName}>
                {e.name} <span className="num">{e.version}</span>{" "}
                <code className="muted">{e.packageName}</code>
              </li>
            ))}
          </ul>
          <button
            onClick={() =>
              run("Apps", async () => {
                const list = await api.listInstalledApps();
                setInstalled(list);
                return `${list.length} app(s) instalado(s)`;
              })
            }
          >
            Listar todos os apps
          </button>
          {installed.length > 0 && (
            <>
              <button
                onClick={() =>
                  run("Copiar", async () => {
                    const text = installed.map((a) => `${a.name}\t${a.packageName}`).join("\n");
                    await navigator.clipboard.writeText(text);
                    return "lista copiada, cole na conversa";
                  })
                }
              >
                Copiar lista
              </button>
              <pre>{installed.map((a) => `${a.name}  ${a.packageName}`).join("\n")}</pre>
            </>
          )}
        </section>
      )}

      <section>
        <h2>Jogo</h2>
        <label>
          Sistema <input value={system} onChange={(e) => setSystem(e.target.value)} />
        </label>
        <label>
          Caminho da ROM <input value={romPath} onChange={(e) => setRomPath(e.target.value)} />
        </label>
        {api.isAndroid ? (
          <>
            <label>
              Core <input value={core} onChange={(e) => setCore(e.target.value)} />
            </label>
            <label>
              Pacote do RetroArch{" "}
              <input value={raPackage} onChange={(e) => setRaPackage(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <label>
              Executável do RetroArch{" "}
              <input value={raDesktop} onChange={(e) => setRaDesktop(e.target.value)} />
            </label>
            <label>
              Caminho do core{" "}
              <input value={coreDesktop} onChange={(e) => setCoreDesktop(e.target.value)} />
            </label>
          </>
        )}
        <p className="muted">
          game_id: <code>{gameId}</code> · base_hash:{" "}
          <code>{localStorage.getItem(baseKey) ?? "nenhum"}</code>
        </p>
        <button className="primary" onClick={play}>
          Jogar
        </button>
        <button onClick={searchSaves}>Procurar save</button>
        {lastExit && (
          <p>
            Sessão de <span className="num">{lastExit}</span>
          </p>
        )}
        <ul>
          {saves.map((s) => (
            <li key={s.path}>
              <code>{s.path}</code> · <span className="num">{s.size} bytes</span> · sha1{" "}
              <code>{s.sha1.slice(0, 10)}</code>{" "}
              <button onClick={() => upload(s)}>Enviar</button>
            </li>
          ))}
        </ul>
      </section>

      <GamepadTester />
    </main>
  );
}
