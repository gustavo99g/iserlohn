import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import { Debug } from "./Debug";
import { SYSTEMS, SystemDef, displayTitle, launcherLabel, systemById, tagsOf } from "./systems";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import "./App.css";
import "./Library.css";

/** Um jogo já com o sistema, para a lista "Jogados recentemente" misturar consoles. */
type Entry = api.Game & { system: string };
type Shelf = { id: string; name: string; subtitle: string; def?: SystemDef; games: Entry[] };

const RECENT = "recent";
const COLS = 6;

export default function App() {
  const [debug, setDebug] = useState(false);
  const [folders, setFolders] = useState(store.loadFolders);
  const [access, setAccess] = useState<boolean | null>(api.isAndroid ? null : true);
  const [library, setLibrary] = useState<api.SystemGames[] | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [plays, setPlays] = useState(store.loadPlays);
  const [nav, setNav] = useState(store.loadNav);

  useEffect(() => store.saveNav(nav), [nav]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? "" : t)), 3500);
  };

  // 1) "Acesso a todos os arquivos": confere ao abrir e sempre que o app volta para a frente.
  useEffect(() => {
    if (!api.isAndroid) return;
    const check = () => api.storageAccess(false).then(setAccess).catch(() => setAccess(false));
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);

  // 2) Pasta de ROMs: na primeira vez, procura o cartão SD e usa <SD>/games.
  useEffect(() => {
    if (!access || folders.romsDir) return;
    if (!api.isAndroid) return;
    api
      .listVolumes()
      .then((vols) => {
        const sd = vols.find((v) => v.removable && v.path);
        if (!sd) return setError("Não achei o cartão SD. Confira se ele está montado.");
        const next = { ...folders, romsDir: `${sd.path}/games` };
        store.saveFolders(next);
        setFolders(next);
      })
      .catch((e) => setError(String(e)));
  }, [access, folders]);

  // 3) Varre a biblioteca.
  const scan = useCallback(() => {
    if (!folders.romsDir) return;
    setError("");
    api
      .scanLibrary(
        folders.romsDir,
        folders.mediaDir,
        SYSTEMS.map((s) => ({ id: s.id, extensions: s.extensions })),
      )
      .then(setLibrary)
      .catch((e) => setError(String(e)));
  }, [folders]);
  useEffect(() => {
    if (access) scan();
  }, [access, scan]);

  // 4) Volta do emulador: registra a sessão do jogo que estava rodando.
  useEffect(() => {
    if (!api.isAndroid) return;
    const listener = api.onGameExited((e) => {
      const running = store.takeRunning();
      if (!running || running.path !== e.romPath) return;
      setPlays(store.recordSession(running.path, running.system, e.durationMs, e.endedAt));
    });
    return () => {
      listener.then((l) => l.unregister()).catch(() => {});
    };
  }, []);

  const shelves = useMemo<Shelf[]>(() => {
    if (!library) return [];
    const byPath = new Map<string, Entry>();
    const list: Shelf[] = [];
    for (const sg of library) {
      const def = systemById(sg.id);
      if (!def || sg.games.length === 0) continue;
      const games = sg.games.map((g) => ({ ...g, system: sg.id }));
      games.forEach((g) => byPath.set(g.path, g));
      list.push({ id: def.id, name: def.name, subtitle: `${def.maker} · ${def.year}`, def, games });
    }
    const recent = Object.entries(plays)
      .sort((a, b) => b[1].lastAt - a[1].lastAt)
      .map(([path]) => byPath.get(path))
      .filter((g): g is Entry => !!g)
      .slice(0, 30);
    if (recent.length) list.unshift({ id: RECENT, name: "Jogados recentemente", subtitle: "Continue de onde parou", games: recent });
    return list;
  }, [library, plays]);

  const shelfIndex = Math.max(0, shelves.findIndex((s) => s.id === nav.system));
  const shelf = shelves[shelfIndex];
  const gameIndex = shelf ? Math.min(nav.game, shelf.games.length - 1) : 0;
  const game = shelf?.games[gameIndex];

  const haptic = () => {
    if (api.isAndroid && localStorage.getItem("haptics") !== '"off"') api.hapticTick().catch(() => {});
  };
  const moveShelf = (delta: number, screen = nav.screen) => {
    if (!shelves.length) return;
    const i = (shelfIndex + delta + shelves.length) % shelves.length;
    haptic();
    setNav({ screen, system: shelves[i].id, game: 0 });
  };
  const moveGame = (delta: number) => {
    if (!shelf) return;
    const i = gameIndex + delta;
    if (i < 0 || i >= shelf.games.length) return;
    haptic();
    setNav({ ...nav, game: i });
  };

  const play = async (g: Entry) => {
    const def = systemById(g.system);
    if (!def) return;
    const l = def.launcher;
    if (!api.isAndroid) return flash("Abrir jogos por aqui só funciona no Android por enquanto.");
    try {
      if (l.kind === "retroarch") {
        store.setRunning(g.path, g.system);
        await api.launchRetroArch("com.retroarch.aarch64", g.path, l.core);
      } else if (l.kind === "duckstation") {
        store.setRunning(g.path, g.system);
        await api.launchIntent({
          packageName: "com.github.stenzek.duckstation",
          activity: ".EmulationActivity",
          extras: { bootPath: g.path },
          romPath: g.path,
        });
      } else {
        flash(`${def.name} abre pelo ${l.emulator} a partir da 0.4. Por enquanto, use o ES-DE.`);
      }
    } catch (e) {
      store.takeRunning();
      flash(`Não abriu: ${e}`);
    }
  };

  useInput((a: Action) => {
    if (debug) return;
    if (a === "select") return setDebug(true);
    if (!shelf) return;
    if (nav.screen === "systems") {
      if (a === "left" || a === "l1") moveShelf(-1);
      else if (a === "right" || a === "r1") moveShelf(1);
      else if (a === "a") setNav({ ...nav, system: shelf.id, screen: "games" });
    } else {
      if (a === "left") moveGame(gameIndex % COLS === 0 ? 0 : -1);
      else if (a === "right") moveGame((gameIndex + 1) % COLS === 0 ? 0 : 1);
      else if (a === "up") moveGame(-COLS);
      else if (a === "down") moveGame(gameIndex + COLS < shelf.games.length ? COLS : shelf.games.length - 1 - gameIndex);
      else if (a === "l1" || a === "l2") moveShelf(-1, "games");
      else if (a === "r1" || a === "r2") moveShelf(1, "games");
      else if (a === "b") setNav({ ...nav, screen: "systems" });
      else if (a === "a" && game) play(game);
    }
  });

  if (debug) return <Debug onClose={() => setDebug(false)} />;

  if (access === false) {
    return (
      <Message title="Liberar acesso aos arquivos">
        O Iserlohn precisa ler as ROMs no cartão SD e as capas do ES-DE. Toque no botão, ative o Iserlohn na lista e
        volte para cá.
        <button className="primary" autoFocus onClick={() => api.storageAccess(true)}>
          Abrir configuração
        </button>
      </Message>
    );
  }
  if (error) {
    return (
      <Message title="Algo deu errado">
        <p className="mono">{error}</p>
        <FolderForm folders={folders} onSave={(f) => (store.saveFolders(f), setFolders(f))} />
        <button onClick={() => setDebug(true)}>Ferramentas de teste</button>
      </Message>
    );
  }
  if (!library) return <Message title="Lendo a biblioteca...">{folders.romsDir}</Message>;
  if (!shelf) {
    return (
      <Message title="Nenhum jogo encontrado">
        Não achei jogos dos sistemas conhecidos em <span className="mono">{folders.romsDir}</span>.
        <FolderForm folders={folders} onSave={(f) => (store.saveFolders(f), setFolders(f))} />
      </Message>
    );
  }

  return (
    <div className="lib">
      {nav.screen === "systems" ? (
        <Systems shelves={shelves} index={shelfIndex} plays={plays} onOpen={(i) => setNav({ screen: "games", system: shelves[i].id, game: 0 })} />
      ) : (
        <Games shelf={shelf} index={gameIndex} plays={plays} onPick={(i) => (i === gameIndex && game ? play(game) : setNav({ ...nav, game: i }))} />
      )}
      <footer className="hints">
        {nav.screen === "systems" ? (
          <>
            <Hint b="◀ ▶">Sistema</Hint>
            <Hint b="A">Abrir</Hint>
          </>
        ) : (
          <>
            <Hint b="A">Jogar</Hint>
            <Hint b="B">Sistemas</Hint>
            <Hint b="L1 R1">Trocar sistema</Hint>
          </>
        )}
        <Hint b="Select">Ferramentas</Hint>
      </footer>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Hint({ b, children }: { b: string; children: React.ReactNode }) {
  return (
    <span className="hint">
      <kbd>{b}</kbd> {children}
    </span>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="message">
      <span className="eyebrow">Iserlohn</span>
      <h1>{title}</h1>
      <div>{children}</div>
    </main>
  );
}

function FolderForm({ folders, onSave }: { folders: store.Folders; onSave: (f: store.Folders) => void }) {
  const [f, setF] = useState(folders);
  return (
    <div>
      <label>
        Pasta das ROMs <input value={f.romsDir} onChange={(e) => setF({ ...f, romsDir: e.target.value })} />
      </label>
      <label>
        Mídias do ES-DE <input value={f.mediaDir} onChange={(e) => setF({ ...f, mediaDir: e.target.value })} />
      </label>
      <button className="primary" onClick={() => onSave(f)}>
        Ler de novo
      </button>
    </div>
  );
}

/** Fundo do sistema: o fanart do último jogado, ou o primeiro jogo que tiver fanart. */
function backdropOf(games: Entry[], plays: Record<string, store.PlayRecord>) {
  const played = [...games].filter((g) => plays[g.path]).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt);
  const pick = [...played, ...games].find((g) => g.media.fanart || g.media.screenshot);
  return pick?.media.fanart ?? pick?.media.screenshot;
}

function Backdrop({ src }: { src?: string }) {
  return <div className="backdrop" style={src ? { backgroundImage: `url("${api.fileUrl(src)}")` } : undefined} />;
}

function Systems({ shelves, index, plays, onOpen }: { shelves: Shelf[]; index: number; plays: Record<string, store.PlayRecord>; onOpen: (i: number) => void }) {
  const s = shelves[index];
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rowRef.current?.children[index]?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [index]);

  const total = s.games.reduce((ms, g) => ms + (plays[g.path]?.totalMs ?? 0), 0);
  const last = s.games
    .filter((g) => plays[g.path])
    .sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt)[0];

  return (
    <>
      <Backdrop src={backdropOf(s.games, plays)} />
      <section className="sys-info">
        <span className="eyebrow">{s.subtitle}</span>
        <h1 className="sys-name">{s.name}</h1>
        <dl className="stats">
          <div>
            <dt>Jogos</dt>
            <dd className="num">{s.games.length}</dd>
          </div>
          <div>
            <dt>Tempo jogado</dt>
            <dd className="num">{total ? store.formatPlaytime(total) : "—"}</dd>
          </div>
          {s.def && (
            <div>
              <dt>Emulador</dt>
              <dd>{launcherLabel(s.def.launcher)}</dd>
            </div>
          )}
        </dl>
        {last && (
          <p className="muted">
            Último jogado: <strong>{displayTitle(last.stem)}</strong>, {store.formatWhen(plays[last.path].lastAt)}
          </p>
        )}
      </section>
      <div className="sys-row" ref={rowRef}>
        {shelves.map((sh, i) => (
          <button key={sh.id} className={`sys-tile${i === index ? " focus" : ""}`} onClick={() => onOpen(i)}>
            <span className="sys-tile-name">{sh.id === RECENT ? "Recentes" : sh.name}</span>
            <span className="num">{sh.games.length}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Games({ shelf, index, plays, onPick }: { shelf: Shelf; index: number; plays: Record<string, store.PlayRecord>; onPick: (i: number) => void }) {
  const g = shelf.games[index];
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gridRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, shelf.id]);

  const def = systemById(g.system);
  const play = plays[g.path];
  const tags = tagsOf(g.stem);
  const shot = g.media.screenshot ?? g.media.titlescreen;

  return (
    <>
      <Backdrop src={g.media.fanart ?? shot} />
      <aside className="game-panel">
        <span className="eyebrow">{shelf.name}</span>
        {shot ? <img className="shot" src={api.fileUrl(shot)} alt="" /> : <div className="shot empty" />}
        {g.media.marquee ? (
          <img className="marquee" src={api.fileUrl(g.media.marquee)} alt={displayTitle(g.stem)} />
        ) : (
          <h1 className="game-title">{displayTitle(g.stem)}</h1>
        )}
        {tags.length > 0 && (
          <p className="tags">
            {tags.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </p>
        )}
        <dl className="stats">
          {shelf.id === RECENT && def && (
            <div>
              <dt>Sistema</dt>
              <dd>{def.name}</dd>
            </div>
          )}
          <div>
            <dt>Tempo jogado</dt>
            <dd className="num">{play ? store.formatPlaytime(play.totalMs) : "—"}</dd>
          </div>
          <div>
            <dt>Última vez</dt>
            <dd>{play ? store.formatWhen(play.lastAt) : "nunca"}</dd>
          </div>
          {def && (
            <div>
              <dt>Emulador</dt>
              <dd>{launcherLabel(def.launcher)}</dd>
            </div>
          )}
        </dl>
      </aside>
      <div className="grid" ref={gridRef} style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }}>
        {shelf.games.map((x, i) => {
          const ratio = systemById(x.system)?.coverRatio ?? 1;
          return (
            <button key={x.path} className={`cover${i === index ? " focus" : ""}`} style={{ aspectRatio: String(ratio) }} onClick={() => onPick(i)}>
              {x.media.cover ? (
                <img src={api.fileUrl(x.media.cover)} alt={displayTitle(x.stem)} loading="lazy" />
              ) : (
                <span className="cover-name">{displayTitle(x.stem)}</span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
