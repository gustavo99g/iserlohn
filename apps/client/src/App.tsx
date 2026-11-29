import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import { Debug } from "./Debug";
import { Extras, Viewer } from "./Extras";
import { Settings } from "./Settings";
import { SYSTEMS, SystemDef, displayTitle, launcherFor, launcherLabel, systemById, tagsOf } from "./systems";
import { Sound, playSound } from "./sound";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import "./App.css";
import "./Library.css";

/** Um jogo já com o sistema, para a prateleira de favoritos misturar consoles. */
type Entry = api.Game & { system: string };
type Shelf = { id: string; name: string; subtitle: string; def?: SystemDef; games: Entry[] };

const FAVS = "favorites";
const COLS = 5;
/** Largura das miniaturas: a grade e o painel da capa. */
const TILE_W = 320;
const PANEL_W = 640;

/** Nome do jogo: o do gamelist do ES-DE, se houver; senão, o nome do arquivo limpo. */
const titleOf = (g: api.Game) => g.meta?.name ?? displayTitle(g.stem);

/** Letra para o pulo por letra: sem acento, números viram "#". */
const letterOf = (g: api.Game) => {
  const c = titleOf(g).normalize("NFD").replace(/\p{Diacritic}/gu, "").charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};

export default function App() {
  const [debug, setDebug] = useState(false);
  const [settings, setSettings] = useState(false);
  const [folders, setFolders] = useState(store.loadFolders);
  const [access, setAccess] = useState<boolean | null>(api.isAndroid ? null : true);
  const cached = useMemo(() => {
    const c = store.loadLibraryCache<api.SystemGames[]>();
    const f = store.loadFolders();
    return c && c.romsDir === f.romsDir && c.mediaDir === f.mediaDir ? c : null;
  }, []);
  const [library, setLibrary] = useState<api.SystemGames[] | null>(cached?.library ?? null);
  const [lastScan, setLastScan] = useState(cached?.at);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [letter, setLetter] = useState("");
  const [plays, setPlays] = useState(store.loadPlays);
  const [favs, setFavs] = useState(store.loadFavs);
  const [prefs, setPrefs] = useState(store.loadPrefs);
  const [nav, setNav] = useState(store.loadNav);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  useEffect(() => store.saveNav(nav), [nav]);
  useEffect(() => store.savePrefs(prefs), [prefs]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? "" : t)), 3500);
  };
  const sound = (s: Sound) => prefs.sounds && playSound(s);
  const haptic = () => {
    if (api.isAndroid && prefs.haptics) api.hapticTick().catch(() => {});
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

  // 3) Varre a biblioteca. Com a leitura anterior guardada, o app já abre com ela e atualiza por trás.
  const scan = useCallback(() => {
    if (!folders.romsDir) return;
    setError("");
    setScanning(true);
    api
      .scanLibrary(
        folders.romsDir,
        folders.mediaDir,
        SYSTEMS.map((s) => ({ id: s.id, extensions: s.extensions })),
      )
      .then((lib) => {
        const at = Date.now();
        setLibrary(lib);
        setLastScan(at);
        store.saveLibraryCache({ romsDir: folders.romsDir, mediaDir: folders.mediaDir, at, library: lib });
      })
      .catch((e) => setError(String(e)))
      .finally(() => setScanning(false));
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
    const order = (games: Entry[]) => {
      const az = [...games].sort((a, b) => titleOf(a).localeCompare(titleOf(b), "pt-BR", { sensitivity: "base" }));
      if (prefs.sort === "played") return az.sort((a, b) => (plays[b.path]?.totalMs ?? 0) - (plays[a.path]?.totalMs ?? 0));
      if (prefs.sort === "recent") return az.sort((a, b) => (plays[b.path]?.lastAt ?? 0) - (plays[a.path]?.lastAt ?? 0));
      return az;
    };
    const list: Shelf[] = [];
    const favorites: Entry[] = [];
    for (const sg of library) {
      const def = systemById(sg.id);
      if (!def || sg.games.length === 0) continue;
      const games = sg.games.map((g) => ({ ...g, system: sg.id }));
      favorites.push(...games.filter((g) => favs.has(g.path)));
      list.push({ id: def.id, name: def.name, subtitle: `${def.maker} · ${def.year}`, def, games: order(games) });
    }
    if (favorites.length) list.unshift({ id: FAVS, name: "Favoritos", subtitle: "Os jogos que você marcou", games: order(favorites) });
    return list;
  }, [library, plays, favs, prefs.sort]);

  const shelfIndex = Math.max(0, shelves.findIndex((s) => s.id === nav.system));
  const shelf = shelves[shelfIndex];
  const gameIndex = shelf ? Math.max(0, Math.min(nav.game, shelf.games.length - 1)) : 0;
  const game = shelf?.games[gameIndex];

  const moveShelf = (delta: number, screen = nav.screen) => {
    if (!shelves.length) return;
    const i = (shelfIndex + delta + shelves.length) % shelves.length;
    haptic();
    sound("move");
    setNav({ screen, system: shelves[i].id, game: 0 });
  };
  const moveGame = (delta: number) => {
    if (!shelf) return;
    const i = gameIndex + delta;
    if (delta === 0 || i < 0 || i >= shelf.games.length) return;
    haptic();
    sound("move");
    setNav({ ...nav, game: i });
  };
  /** L2/R2: vai para a primeira letra anterior ou seguinte (só na ordem A a Z faz sentido). */
  const jumpLetter = (dir: 1 | -1) => {
    if (!shelf) return;
    const letters = shelf.games.map(letterOf);
    const cur = letters[gameIndex];
    let i = gameIndex;
    if (dir === 1) {
      while (i < letters.length && letters[i] === cur) i++;
      if (i >= letters.length) return;
    } else {
      // Volta ao começo da letra atual; se já está nele, ao começo da anterior.
      while (i > 0 && letters[i - 1] === cur) i--;
      if (i === gameIndex) {
        if (i === 0) return;
        const prev = letters[i - 1];
        i--;
        while (i > 0 && letters[i - 1] === prev) i--;
      }
    }
    haptic();
    sound("move");
    setNav({ ...nav, game: i });
    setLetter(letters[i]);
  };
  useEffect(() => {
    if (!letter) return;
    const t = window.setTimeout(() => setLetter(""), 700);
    return () => window.clearTimeout(t);
  }, [letter, gameIndex]);

  const toggleFav = (g: Entry) => {
    const next = new Set(favs);
    const on = !next.has(g.path);
    if (on) next.add(g.path);
    else next.delete(g.path);
    store.saveFavs(next);
    setFavs(next);
    sound(on ? "fav" : "back");
    flash(on ? `${titleOf(g)} entrou nos favoritos` : `${titleOf(g)} saiu dos favoritos`);
  };

  const play = async (g: Entry) => {
    const def = systemById(g.system);
    if (!def) return;
    const l = launcherFor(def, prefs.cores);
    if (!api.isAndroid) return flash("Abrir jogos por aqui só funciona no Android por enquanto.");
    sound("ok");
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

  const openExtras = () => {
    if (!game?.media.extras.length) return;
    sound("ok");
    setViewer({ i: 0, page: 0, pages: 0 });
  };

  useInput((a: Action) => {
    if (debug || settings) return;
    if (viewer && game) {
      const n = game.media.extras.length;
      const page = (d: number) => {
        const p = Math.max(0, Math.min(viewer.pages - 1, viewer.page + d));
        if (p !== viewer.page) sound("move");
        setViewer({ ...viewer, page: p });
      };
      if (a === "left" || a === "right") {
        if (n < 2) return;
        sound("move");
        setViewer({ i: (viewer.i + (a === "left" ? -1 : 1) + n) % n, page: 0, pages: 0 });
      } else if (a === "down") page(1);
      else if (a === "up") page(-1);
      else if (a === "r1") page(10);
      else if (a === "l1") page(-10);
      else if (a === "b" || a === "x") {
        sound("back");
        setViewer(null);
      }
      return;
    }
    if (a === "start") {
      sound("ok");
      return setSettings(true);
    }
    if (!shelf) return;
    if (nav.screen === "systems") {
      if (a === "left" || a === "l1") moveShelf(-1);
      else if (a === "right" || a === "r1") moveShelf(1);
      else if (a === "a") {
        sound("ok");
        setNav({ ...nav, system: shelf.id, screen: "games" });
      }
    } else {
      if (a === "left") moveGame(gameIndex % COLS === 0 ? 0 : -1);
      else if (a === "right") moveGame((gameIndex + 1) % COLS === 0 ? 0 : 1);
      else if (a === "up") moveGame(-COLS);
      else if (a === "down") moveGame(gameIndex + COLS < shelf.games.length ? COLS : shelf.games.length - 1 - gameIndex);
      else if (a === "l1") moveShelf(-1, "games");
      else if (a === "r1") moveShelf(1, "games");
      else if (a === "l2") jumpLetter(-1);
      else if (a === "r2") jumpLetter(1);
      else if (a === "y" && game) toggleFav(game);
      else if (a === "x") openExtras();
      else if (a === "select") {
        const sorts: store.Sort[] = ["az", "played", "recent"];
        const next = sorts[(sorts.indexOf(prefs.sort) + 1) % sorts.length];
        sound("move");
        setPrefs({ ...prefs, sort: next });
        setNav({ ...nav, game: 0 });
        flash(`Ordem: ${store.SORT_LABEL[next]}`);
      } else if (a === "b") {
        sound("back");
        setNav({ ...nav, screen: "systems" });
      } else if (a === "a" && game) play(game);
    }
  });

  if (debug) return <Debug onClose={() => setDebug(false)} />;

  const saveFolders = (f: store.Folders) => {
    store.saveFolders(f);
    setFolders(f);
  };

  if (settings) {
    return (
      <Stage>
        <Settings
          prefs={prefs}
          folders={folders}
          scanning={scanning}
          lastScan={lastScan}
          onPrefs={setPrefs}
          onFolders={saveFolders}
          onRescan={scan}
          onDebug={() => {
            setSettings(false);
            setDebug(true);
          }}
          onClose={() => setSettings(false)}
          sound={sound}
        />
      </Stage>
    );
  }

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
        <FolderForm folders={folders} onSave={saveFolders} />
        <button onClick={() => setDebug(true)}>Ferramentas de teste</button>
      </Message>
    );
  }
  if (!library) return <Message title="Lendo a biblioteca...">{folders.romsDir}</Message>;
  if (!shelf) {
    return (
      <Message title="Nenhum jogo encontrado">
        Não achei jogos dos sistemas conhecidos em <span className="mono">{folders.romsDir}</span>.
        <FolderForm folders={folders} onSave={saveFolders} />
      </Message>
    );
  }

  const toSystems = () => setNav({ ...nav, screen: "systems" });
  return (
    <Stage>
      {nav.screen === "systems" ? (
        <Systems
          shelves={shelves}
          index={shelfIndex}
          plays={plays}
          cores={prefs.cores}
          onPick={(i) => (i === shelfIndex ? setNav({ screen: "games", system: shelves[i].id, game: 0 }) : setNav({ ...nav, system: shelves[i].id, game: 0 }))}
          onMove={moveShelf}
        />
      ) : (
        <Games
          shelf={shelf}
          shelfPos={shelfIndex}
          shelfCount={shelves.length}
          index={gameIndex}
          plays={plays}
          favs={favs}
          prefs={prefs}
          paused={!!viewer}
          onPick={(i) => (i === gameIndex && game ? play(game) : setNav({ ...nav, game: i }))}
          onPlay={() => game && play(game)}
          onExtras={openExtras}
          onFav={() => game && toggleFav(game)}
          onBack={toSystems}
          onMove={(d) => moveShelf(d, "games")}
        />
      )}
      {viewer && game && game.media.extras.length > 0 && (
        <Extras title={titleOf(game)} extras={game.media.extras} viewer={viewer} onPages={(pages) => setViewer((v) => (v ? { ...v, pages } : v))} />
      )}
      {letter && <div className="letter-pop">{letter}</div>}
      {toast && <div className="toast">{toast}</div>}
    </Stage>
  );
}

/**
 * As telas são desenhadas em 1280x720, como no protótipo, e escaladas para a tela do aparelho.
 * No Odin 3 (1920x1080 com densidade 2) a WebView tem 960x540, e tudo fica proporcional.
 */
function Stage({ children }: { children: React.ReactNode }) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1280, window.innerHeight / 720));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div className="stage-wrap">
      <div className="stage" style={{ transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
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

/** O símbolo do Iserlohn: esfera com o equador e um ponto âmbar no centro. */
function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#c8e0f4" strokeWidth="1.8">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M6.5 12a5.5 5.5 0 0 1 11 0" />
      <circle cx="12" cy="12" r="1.7" fill="#e8a840" stroke="none" />
    </svg>
  );
}

const Corners = () => <span className="isl-corners" aria-hidden="true" />;

function Hint({ b, round, primary, children }: { b: string; round?: boolean; primary?: boolean; children: React.ReactNode }) {
  return (
    <span className="hint">
      <span className={`key${round ? " round" : ""}${primary ? " primary" : ""}`}>{b}</span>
      {children}
    </span>
  );
}

const Chevron = ({ dir }: { dir: "left" | "right" }) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
  </svg>
);

const Star = ({ size = 16 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" />
  </svg>
);

// ---------- Miniaturas ----------

/** Miniaturas já prontas nesta abertura do app (caminho original -> miniatura). */
const thumbs = new Map<string, api.Thumb>();
/** Proporção das capas de cada sistema, medida nas próprias capas (caminho -> largura/altura). */
const coverRatios = new Map<string, Map<string, number>>();

function medianRatio(system: string) {
  const all = [...(coverRatios.get(system)?.values() ?? [])].sort((a, b) => a - b);
  return all.length >= 3 ? all[Math.floor(all.length / 2)] : undefined;
}

/**
 * Imagem do aparelho mostrada pela miniatura em cache. Só pede a miniatura quando chega perto da tela.
 * Se a miniatura falhar (ou fora do Android), mostra a imagem original.
 */
function Thumb({ path, width, alt, eager, onSize }: { path: string; width: number; alt: string; eager?: boolean; onSize?: (t: api.Thumb) => void }) {
  const key = `${path}@${width}`;
  const [thumb, setThumb] = useState(() => thumbs.get(key));
  const ref = useRef<HTMLImageElement>(null);
  const sizeRef = useRef(onSize);
  sizeRef.current = onSize;

  useEffect(() => {
    const known = thumbs.get(key);
    setThumb(known);
    if (known) return sizeRef.current?.(known);
    let dead = false;
    const load = () =>
      api
        .thumbnail(path, width)
        .then((t) => {
          thumbs.set(key, t);
          if (dead) return;
          setThumb(t);
          sizeRef.current?.(t);
        })
        .catch(() => !dead && setThumb({ path, width: 0, height: 0 }));
    if (eager || !ref.current) {
      load();
      return () => void (dead = true);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        load();
      },
      { rootMargin: "400px" },
    );
    io.observe(ref.current);
    return () => {
      dead = true;
      io.disconnect();
    };
  }, [key, path, width, eager]);

  return <img ref={ref} src={thumb ? api.fileUrl(thumb.path) : undefined} alt={alt} className={thumb ? "" : "loading"} />;
}

/** Fundo em tela cheia. Imagem pequena (print de 256 px, fanart fraco) fica desfocada em vez de pixelada. */
function Backdrop({ path }: { path?: string }) {
  const [soft, setSoft] = useState(false);
  useEffect(() => setSoft(false), [path]);
  if (!path) return null;
  return (
    <img
      className={`bg${soft ? " soft" : ""}`}
      src={api.fileUrl(path)}
      alt=""
      aria-hidden="true"
      onLoad={(e) => setSoft(e.currentTarget.naturalWidth < 1100)}
    />
  );
}

/** Fundo do sistema: o fanart do último jogado, ou o primeiro jogo que tiver fanart. */
function backdropOf(games: Entry[], plays: Record<string, store.PlayRecord>) {
  const played = games.filter((g) => plays[g.path]).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt);
  const pick = [...played, ...games].find((g) => g.media.fanart) ?? [...played, ...games].find((g) => g.media.screenshot);
  return pick?.media.fanart ?? pick?.media.screenshot;
}

function ConsoleArt({ shelf, size }: { shelf: Shelf; size: "big" | "small" }) {
  if (shelf.def?.art) return <img className={`console-art ${size}`} src={`/consoles/${shelf.def.id}.webp`} alt="" />;
  if (shelf.id === FAVS) {
    return (
      <span className={`console-art ${size} fav-art`}>
        <Star size={size === "big" ? 120 : 64} />
      </span>
    );
  }
  return <span className={`console-mark ${size}`}>{shelf.def?.short ?? shelf.name}</span>;
}

function Systems({
  shelves,
  index,
  plays,
  cores,
  onPick,
  onMove,
}: {
  shelves: Shelf[];
  index: number;
  plays: Record<string, store.PlayRecord>;
  cores: Record<string, string>;
  onPick: (i: number) => void;
  onMove: (d: number) => void;
}) {
  const s = shelves[index];
  const n = shelves.length;
  // Até 2 de cada lado, sem repetir sistema quando há poucos.
  const offsets = n >= 5 ? [-2, -1, 0, 1, 2] : n === 4 ? [-1, 0, 1, 2] : n === 3 ? [-1, 0, 1] : n === 2 ? [0, 1] : [0];
  const total = s.games.reduce((ms, g) => ms + (plays[g.path]?.totalMs ?? 0), 0);
  const last = s.games.filter((g) => plays[g.path]).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt)[0];

  return (
    <div className="screen">
      <Backdrop path={backdropOf(s.games, plays)} />
      <div className="shade shade-systems" aria-hidden="true" />

      <header className="topbar">
        <span className="brand">
          <Logo />
          Iserlohn
        </span>
        <nav className="tabs" aria-label="Seções">
          <span className="tab on">Biblioteca</span>
        </nav>
      </header>

      <div className="flex1" />

      <div className="carousel-nav">
        <span className="pos">
          {index + 1} de {n}
        </span>
        <button type="button" className="sq" onClick={() => onMove(-1)} aria-label="Sistema anterior">
          <Chevron dir="left" />
        </button>
        <button type="button" className="sq" onClick={() => onMove(1)} aria-label="Próximo sistema">
          <Chevron dir="right" />
        </button>
      </div>

      <section className="carousel" aria-label="Sistemas">
        {offsets.map((off) => {
          const i = (index + off + n) % n;
          const c = shelves[i];
          if (off !== 0) {
            return (
              <button key={c.id + off} type="button" className="side-card" style={{ opacity: Math.abs(off) === 2 ? 0.5 : 0.85 }} onClick={() => onPick(i)} aria-label={c.name}>
                <span className="side-art">
                  <ConsoleArt shelf={c} size="small" />
                </span>
                <span className="side-name">{c.def?.short ?? c.name}</span>
              </button>
            );
          }
          return (
            <span key={c.id} className="center-wrap">
              <button type="button" className="center-card" onClick={() => onPick(i)} aria-label={`Abrir ${c.name}`}>
                <Corners />
                <span className="center-art">
                  <ConsoleArt shelf={c} size="big" />
                </span>
                <span className="center-body">
                  <span className="maker">{c.subtitle}</span>
                  <span className="center-name">{c.name}</span>
                  <span className="desc">{c.def?.desc ?? "Os jogos que você marcou com Y, de todos os sistemas."}</span>
                  <span className="counts">
                    <span>
                      <b>{c.games.length}</b> jogos
                    </span>
                    <span>
                      <b>{total ? store.formatPlaytime(total) : "0 h"}</b> jogadas
                    </span>
                  </span>
                  <span className="facts">
                    <span className="k">Último jogado</span>
                    <span className="v">
                      {last ? (
                        <>
                          {titleOf(last)} <span className="dim">· {store.formatWhen(plays[last.path].lastAt)}</span>
                        </>
                      ) : (
                        <span className="dim">Nenhum ainda</span>
                      )}
                    </span>
                    {c.def && (
                      <>
                        <span className="k">Emulador</span>
                        <span className={`v${c.def.launcher.kind === "soon" ? " warn" : ""}`}>{launcherLabel(launcherFor(c.def, cores))}</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            </span>
          );
        })}
      </section>

      <footer className="hints">
        <Hint b="◀ ▶">Navegar</Hint>
        <Hint b="A" round primary>
          Abrir
        </Hint>
        <Hint b="START">Configurações</Hint>
      </footer>
    </div>
  );
}

function Games({
  shelf,
  shelfPos,
  shelfCount,
  index,
  plays,
  favs,
  prefs,
  paused,
  onPick,
  onPlay,
  onExtras,
  onFav,
  onBack,
  onMove,
}: {
  shelf: Shelf;
  shelfPos: number;
  shelfCount: number;
  index: number;
  plays: Record<string, store.PlayRecord>;
  favs: Set<string>;
  prefs: store.Prefs;
  paused: boolean;
  onPick: (i: number) => void;
  onPlay: () => void;
  onExtras: () => void;
  onFav: () => void;
  onBack: () => void;
  onMove: (d: number) => void;
}) {
  const g = shelf.games[index];
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gridRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, shelf.id]);

  // Proporção das capas: a medida nas capas deste sistema; até lá, a do cadastro do sistema.
  const ratioKey = shelf.id;
  const fallbackRatio = shelf.def?.coverRatio ?? 0.75;
  const [ratio, setRatio] = useState(() => medianRatio(ratioKey) ?? fallbackRatio);
  useEffect(() => setRatio(medianRatio(ratioKey) ?? fallbackRatio), [ratioKey, fallbackRatio]);
  const onSize = useCallback(
    (path: string, t: api.Thumb) => {
      if (!t.width || !t.height) return;
      let m = coverRatios.get(ratioKey);
      if (!m) coverRatios.set(ratioKey, (m = new Map()));
      m.set(path, t.width / t.height);
      const med = medianRatio(ratioKey);
      if (med) setRatio((prev) => (Math.abs(prev - med) > 0.03 ? med : prev));
    },
    [ratioKey],
  );

  const def = systemById(g.system);
  const play = plays[g.path];
  const tags = tagsOf(g.stem);
  const bg = g.media.fanart ?? g.media.screenshot ?? g.media.titlescreen;
  const file = g.path.split("/").pop() ?? "";
  const ext = file.includes(".") ? file.split(".").pop()!.toUpperCase() : "";
  const soon = def?.launcher.kind === "soon";
  const meta = g.meta ?? undefined;
  const fav = favs.has(g.path);
  const extras = g.media.extras.length;

  return (
    <div className="screen">
      <Backdrop path={bg} />
      <div className="shade shade-games" aria-hidden="true" />

      <header className="topbar games-top">
        <button type="button" className="sq solid" onClick={onBack} aria-label="Voltar para os sistemas">
          <Chevron dir="left" />
        </button>
        <button type="button" className="shoulder" onClick={() => onMove(-1)} aria-label="Sistema anterior">
          L1
        </button>
        <div className="sys-title">
          <h1>{shelf.name}</h1>
          <span className="dim">{shelf.games.length} jogos</span>
        </div>
        <button type="button" className="shoulder" onClick={() => onMove(1)} aria-label="Próximo sistema">
          R1
        </button>
        <span className="dim right">
          {store.SORT_LABEL[prefs.sort]} · jogo {index + 1} de {shelf.games.length}
          {shelfCount > 1 && ` · sistema ${shelfPos + 1} de ${shelfCount}`}
        </span>
      </header>

      <div className="games-body">
        <aside className="panel" aria-label="Jogo selecionado">
          <Snap game={g} withSound={prefs.videoSound} paused={paused} />

          <div className="title-block">
            {g.media.marquee ? <img className="marquee" src={api.fileUrl(g.media.marquee)} alt={titleOf(g)} /> : <h2>{titleOf(g)}</h2>}
            <span className="amber-line">
              {fav && (
                <span className="fav-mark">
                  <Star size={13} /> Favorito ·{" "}
                </span>
              )}
              {[def?.short, meta?.year, meta?.genre, ...(meta ? [] : tags)].filter(Boolean).join(" · ")}
            </span>
          </div>

          {meta?.desc && <p className="synopsis">{meta.desc}</p>}

          <div className="facts-grid">
            <span>
              <span className="k">Desenvolvedora</span>
              <span className="v">{meta?.developer ?? meta?.publisher ?? "—"}</span>
            </span>
            <span>
              <span className="k">Jogadores</span>
              <span className="v">{meta?.players ?? "—"}</span>
            </span>
            <span>
              <span className="k">Emulador</span>
              <span className={`v${soon ? " warn" : ""}`}>{def ? launcherLabel(launcherFor(def, prefs.cores)) : "?"}</span>
            </span>
            <span>
              <span className="k">Tempo jogado</span>
              <span className="v">{play ? store.formatPlaytime(play.totalMs) : "Nunca jogado"}</span>
            </span>
            <span>
              <span className="k">Última vez</span>
              <span className="v">{play ? store.formatWhen(play.lastAt) : "Nenhuma"}</span>
            </span>
            <span>
              <span className="k">Arquivo</span>
              <span className="v">{ext || "?"} · {tags.length ? tags.join(", ") : "cartão SD"}</span>
            </span>
          </div>

          <div className="actions">
            <button type="button" className={`btn-play${soon ? " off" : ""}`} onClick={onPlay}>
              {!soon && <Corners />}
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M7 4.5v15l12-7.5z" />
              </svg>
              {soon ? "Em breve" : "Jogar"}
            </button>
            {extras > 0 && (
              <button type="button" className="btn-side" onClick={onExtras}>
                <span className="key round">X</span>
                Extras ({extras})
              </button>
            )}
            <button type="button" className={`btn-side${fav ? " on" : ""}`} onClick={onFav} aria-pressed={fav}>
              <span className="key round">Y</span>
              <Star size={14} />
            </button>
          </div>
        </aside>

        <section className="grid-wrap" aria-label="Jogos">
          <div className="grid" ref={gridRef}>
            {shelf.games.map((x, i) => {
              const on = i === index;
              return (
                <button key={x.path} type="button" className={`tile${on ? " on" : ""}`} style={{ aspectRatio: String(ratio) }} onClick={() => onPick(i)} aria-label={titleOf(x)} aria-pressed={on}>
                  {on && <Corners />}
                  {x.media.cover ? <Thumb path={x.media.cover} width={TILE_W} alt="" onSize={(t) => onSize(x.path, t)} /> : <span className="tile-name">{titleOf(x)}</span>}
                  {favs.has(x.path) && (
                    <span className="tile-fav">
                      <Star size={12} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <footer className="hints">
        <Hint b="L1 R1">Sistema</Hint>
        <Hint b="L2 R2">Letra</Hint>
        <Hint b="SELECT">Ordem</Hint>
        <Hint b="Y" round>
          Favorito
        </Hint>
        <Hint b="A" round primary>
          Jogar
        </Hint>
        <Hint b="B" round>
          Voltar
        </Hint>
      </footer>
    </div>
  );
}

/** Espera antes de trocar a capa pelo vídeo de prévia. */
const VIDEO_DELAY = 2000;

/**
 * Painel do jogo: mostra a capa; parado 2 segundos no mesmo jogo, toca o vídeo de prévia do ES-DE com som.
 * Sem capa, mostra o print. Para quando o app sai da frente (ao abrir o emulador) ou um extra está aberto.
 */
function Snap({ game, withSound, paused }: { game: api.Game; withSound: boolean; paused: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const videoRef = useRef<HTMLVideoElement>(null);
  const video = game.media.video;
  const still = game.media.cover ?? game.media.screenshot ?? game.media.titlescreen;

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    setPlaying(false);
    if (!video || hidden || paused) return;
    const t = window.setTimeout(() => setPlaying(true), VIDEO_DELAY);
    return () => window.clearTimeout(t);
  }, [game.path, video, hidden, paused]);

  useEffect(() => {
    const v = videoRef.current;
    if (!playing || !v) return;
    v.muted = !withSound;
    v.volume = 0.8;
    // Se o Android não deixar tocar com som, toca sem.
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => setPlaying(false));
    });
  }, [playing, withSound, video]);

  return (
    <div className="snap">
      {playing && video ? (
        <video key={video} ref={videoRef} src={api.fileUrl(video)} loop playsInline onError={() => setPlaying(false)} />
      ) : still ? (
        <Thumb key={still} path={still} width={PANEL_W} alt={`Capa de ${titleOf(game)}`} eager />
      ) : (
        <span className="dim">Sem imagem</span>
      )}
      <span className="snap-tags">
        {video && !playing && (
          <span>
            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 4v16l14-8z" />
            </svg>
            Vídeo em 2 s
          </span>
        )}
        <span className="push">{playing ? "Vídeo" : game.media.cover ? "Capa" : "Print do jogo"}</span>
      </span>
    </div>
  );
}
