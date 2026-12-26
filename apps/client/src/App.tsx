import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import { Debug } from "./Debug";
import { Extras, Viewer } from "./Extras";
import { Menu, MenuRow, cycle } from "./Menu";
import { ScrapeStatus, Settings } from "./Settings";
import { Review, ReviewEntry } from "./Review";
import { Thumb, warmThumb } from "./Thumb";
import { ALL, CollectionView, CollectionsHome, GamePicker, NameEditor, RECENT, StartMenu, collectionGames } from "./Collections";
import { Ended, Launching, Opening, SessionEnd } from "./Play";
import { Backdrop } from "./Backdrop";
import { Details } from "./Details";
import { Conflict, SaveHistory } from "./Sync";
import { CATALOG_SYSTEMS, CatalogPage, Explore, Hero, Owned, Search, Wishlist, buildShelves, ownedIndex, ownedOf } from "./Store";
import { EmptyLibrary, EmptySystem, Splash } from "./States";
import { Setup } from "./Setup";
import { EmuPrefs, allBiosDirs, Launcher, Manifest, SYSTEMS, SystemDef, chosenOption, displayTitle, installedPackage, launcherFor, launcherLabel, launcherOf, optionsFor, systemById, tagsOf } from "./systems";
import { EmuMissing, EmuPicker, EmulatorsScreen } from "./Emulators";
import { Sound, playSound } from "./sound";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import { useLibrarySync } from "./useLibrarySync";
import "./App.css";
import "./Library.css";

/** Um jogo já com o sistema, para a prateleira de favoritos misturar consoles. */
type Entry = api.Game & { system: string };
/** `all`: os jogos sem filtro (para montar as opções de gênero e década); `games`: os que aparecem. */
type Shelf = { id: string; name: string; subtitle: string; def?: SystemDef; games: Entry[]; all: Entry[] };
type Filter = { genre?: string; decade?: string };
/** Telas da loja abertas por cima do Explorar (a última é a da frente). */
type StoreView = { kind: "game"; game: api.CatalogGame; from: string } | { kind: "wishes" } | { kind: "search"; system?: string };

const FAVS = "favorites";
const COLS = 5;
/** Largura das miniaturas: a grade e o painel da capa. */
const TILE_W = 320;
const PANEL_W = 640;

/** Nome do jogo: o do gamelist do ES-DE, se houver; senão, o nome do arquivo limpo. */
const titleOf = (g: api.Game) => g.meta?.name ?? displayTitle(g.stem);
/** O emulador que abre o jogo e os nomes que o Rust usa para achar os saves dele. */
const emuOf = (g: api.Game, l: Launcher) => ({
  id: l.kind === "app" ? l.app.id : "retroarch",
  name: l.kind === "app" ? l.app.name : "RetroArch",
  names: [titleOf(g), g.stem, ...(g.discs ?? []).map((d) => d.split("/").pop() ?? d)],
  core: l.kind === "retroarch" ? l.core : undefined,
});

/** Gênero principal ("Role Playing Game / Action" -> "Role Playing Game"). */
const genreOf = (g: api.Game) => g.meta?.genre?.split(/[/,]/)[0].trim() || undefined;
/** "1995" -> "1990" (anos 90). */
const decadeOf = (g: api.Game) => (g.meta?.year && /^\d{4}/.test(g.meta.year) ? `${g.meta.year.slice(0, 3)}0` : undefined);
const passes = (g: api.Game, f?: Filter) => !f || ((!f.genre || genreOf(g) === f.genre) && (!f.decade || decadeOf(g) === f.decade));
const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "pt-BR"));

/** Letra para o pulo por letra: sem acento, números viram "#". */
const letterOf = (g: api.Game) => {
  const c = titleOf(g).normalize("NFD").replace(/\p{Diacritic}/gu, "").charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};

// Teclado na tela: no Odin ele cobre a metade de baixo e a WebView não encolhe. Enquanto um campo de
// texto tem o foco, as janelas sobem para a metade de cima (classe "typing") e o campo rola para a vista.
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) return;
    document.body.classList.add("typing");
    const el = e.target;
    setTimeout(() => el.scrollIntoView({ block: "nearest" }), 50);
  });
  document.addEventListener("focusout", () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (!(a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement)) document.body.classList.remove("typing");
    }, 0);
  });
}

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
  /** Tempo de jogo só deste aparelho; `plays`, mais abaixo, soma os outros. */
  const [ownPlays, setPlays] = useState(store.loadPlays);
  const [favs, setFavs] = useState(store.loadFavs);
  const [hidden, setHidden] = useState(store.loadHidden);
  const [filters, setFilters] = useState<Record<string, Filter>>({});
  const [menu, setMenu] = useState(false);
  const [saver, setSaver] = useState(false);
  const lastInput = useRef(Date.now());
  const [active, setActive] = useState(!document.hidden);
  const [prefs, setPrefs] = useState(store.loadPrefs);
  const [nav, setNav] = useState(store.loadNav);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [details, setDetails] = useState(false);
  const [keys, setKeys] = useState(store.loadScraperKeys);
  const [startMenu, setStartMenu] = useState(false);
  const [coll, setColl] = useState<null | { id: string | null }>(null);
  const [collections, setCollections] = useState(store.loadCollections);
  const [collGame, setCollGame] = useState<Entry | null>(null);
  const [picker, setPicker] = useState(false);
  const [naming, setNaming] = useState<null | { mode: "new" } | { mode: "rename"; id: string }>(null);
  const [collMenu, setCollMenu] = useState<null | { focused?: Entry; confirm?: boolean }>(null);
  const [scrape, setScrape] = useState<ScrapeStatus | null>(null);
  // Lista "Jogos para revisar" (Configurações, Artes).
  const [reviewCount, setReviewCount] = useState(() => Object.keys(store.loadScrapeReview()).length);
  const [reviewing, setReviewing] = useState(false);
  const stopScrape = useRef(false);
  // Primeiro uso: quem já tinha a pasta das ROMs da 0.2 não passa por ele.
  const [setup, setSetup] = useState<null | { step: number }>(() => (store.loadSetupDone() || store.loadFolders().romsDir ? null : { step: 0 }));
  const [opening, setOpening] = useState<{ game: Entry; rom: string; op: Opening; l: Launcher; pkg: string } | null>(null);
  // Emuladores: apps instalados (null enquanto não sabe; fora do Android, tudo conta como instalado),
  // tela 9 (pelas Configurações), 9b (escolher ao jogar ou trocar) e 9c (emulador não encontrado).
  const [installed, setInstalled] = useState<Set<string> | null>(null);
  const [emuScreen, setEmuScreen] = useState<null | { at: number }>(null);
  const [bios, setBios] = useState<{ scan: api.BiosDir[]; shared: string[] } | null>(null);
  const [storageOk, setStorageOk] = useState<boolean | null>(null);
  const [emuPick, setEmuPick] = useState<null | { game: Entry; mode: "play" | "change" }>(null);
  const [emuMissing, setEmuMissing] = useState<null | { game: Entry; app: Manifest; perGame: boolean }>(null);
  const [ended, setEnded] = useState<(Ended & { game: string; system: string }) | null>(null);
  // Sync de saves (0.5): servidor, o que ele guarda (hashes em uso), conflito (tela 8) e histórico (13).
  const [server, setServer] = useState(store.loadServer);
  const [cloud, setCloud] = useState<Set<string> | null>(null);
  const [cloudOff, setCloudOff] = useState(false);
  // O servidor respondeu, mas recusou o token: tentar de novo não resolve, é preciso trocar.
  const [wrongToken, setWrongToken] = useState(false);
  const [pending, setPending] = useState(() => store.loadPending().length);
  const [conflict, setConflict] = useState<null | { open: NonNullable<typeof opening>; report: api.SyncReport }>(null);
  const [history, setHistory] = useState<null | { title: string; game: api.GameRef }>(null);
  const libraryRef = useRef(library);
  libraryRef.current = library;

  const plays = useLibrarySync({ library, online: !!server.url && !cloudOff && active, favs, collections, plays: ownPlays, onFavs: setFavs, onCollections: setCollections });

  useEffect(() => store.saveNav(nav), [nav]);
  useEffect(() => store.savePrefs(prefs), [prefs]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? "" : t)), 3500);
  };
  const sound = (s: Sound) => prefs.sounds && playSound(s);
  const cfg = server.url ? store.syncCfg(prefs) : null;
  /** O jogo do jeito que o sync de saves precisa (o emulador é o que abre ele agora). */
  const gameRef = (g: Entry, emu: { id: string; names: string[]; core?: string }): api.GameRef => ({
    romPath: g.path,
    system: g.system,
    title: titleOf(g),
    emulator: emu.id,
    names: emu.names,
    serials: store.serialsOf(g.path),
    discs: g.discs ?? undefined,
    // O servidor mostra o tempo de cada aparelho ao lado do save dele.
    playMs: ownPlays[g.path]?.totalMs,
    core: emu.core,
    states: prefs.syncStates,
  });
  /** Histórico de saves (tela 13) do jogo, com o emulador escolhido para ele. */
  const openHistory = (g: Entry) => {
    const def = systemById(g.system);
    if (!def) return;
    const l = launcherOf(def, chosenOption(def, prefs, g.path).id);
    const emu = l.kind === "soon" ? { id: "", names: [] } : emuOf(g, l);
    setHistory({ title: titleOf(g), game: gameRef(g, emu) });
  };
  /** Pergunta ao servidor o que ele guarda: os selos "na nuvem" e o aviso de servidor fora (17c). */
  const refreshCloud = useCallback(() => {
    const c = store.syncCfg(store.loadPrefs());
    if (!c) {
      setCloud(null);
      setCloudOff(false);
      return Promise.resolve();
    }
    return api
      .syncOverview(c)
      .then(async (v) => {
        setCloud(v ? new Set(v.map((x) => x.hash)) : null);
        setCloudOff(!v);
        setWrongToken(false);
        if (!v) return;
        // O servidor voltou: envia o que ficou na fila no fim das sessões sem rede.
        let sent = false;
        for (const p of store.loadPending()) {
          const r = await api.syncAfter(c, p.game, p.since).catch(() => null);
          if (r && !r.offline) {
            store.removePending(p.game.romPath);
            sent = true;
          }
        }
        setPending(store.loadPending().length);
        if (sent) api.syncOverview(c).then((v2) => v2 && setCloud(new Set(v2.map((x) => x.hash)))).catch(() => {});
      })
      .catch((e) => {
        setCloudOff(true);
        setWrongToken(api.isWrongToken(e));
      });
  }, []);
  // Servidor fora (17c): tenta de novo a cada 20 s enquanto o app está na frente.
  useEffect(() => {
    if (!cloudOff || !active) return;
    const t = window.setInterval(refreshCloud, 20000);
    return () => window.clearInterval(t);
  }, [cloudOff, active, refreshCloud]);
  useEffect(() => {
    if (active) refreshCloud();
  }, [active, refreshCloud, server]);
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
    if (!access || folders.romsDir || setup || store.loadSetupDone()) return;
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
  }, [access, folders, setup]);

  // 3) Varre a biblioteca. Com a leitura anterior guardada, o app já abre com ela e atualiza por trás.
  const scan = useCallback(() => {
    const dirs = store.romsDirsOf(folders);
    if (!dirs.length) return;
    setScanning(true);
    const specs = SYSTEMS.map((s) => ({ id: s.id, extensions: s.extensions }));
    // A primeira pasta é obrigatória; as outras, se falharem (cartão fora), só ficam de fora.
    Promise.all(dirs.map((d, i) => api.scanLibrary(d, folders.mediaDir, specs).catch((e) => (i === 0 ? Promise.reject(e) : []))))
      .then((libs) => {
        const lib = libs[0].map((sg) => ({ ...sg, games: [...sg.games, ...libs.slice(1).flatMap((l) => l.find((x) => x.id === sg.id)?.games ?? [])] }));
        const at = Date.now();
        setError("");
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
  // Cartão SD que ainda não montou (o Iserlohn como tela inicial abre antes dele): tenta de novo
  // sozinho, sem precisar fechar o app.
  useEffect(() => {
    if (!error || !access || !active) return;
    const t = window.setInterval(scan, 5000);
    return () => window.clearInterval(t);
  }, [error, access, active, scan]);
  useEffect(() => {
    if (error && libraryRef.current) flash(`Mostrando a última leitura da biblioteca: ${error}`);
  }, [error]);

  // App na frente ou não: o Android avisa ao bloquear a tela; o navegador, pelo visibilitychange.
  useEffect(() => {
    const onVis = () => setActive(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    const listener = api.isAndroid ? api.onAppState((e) => setActive(e.active)) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      listener?.then((l) => l.unregister()).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!active) setSaver(false);
  }, [active]);
  // Apps instalados: ao abrir e sempre que o Iserlohn volta para a frente (a pessoa pode ter instalado um emulador).
  const refreshInstalled = useCallback(() => {
    if (!api.isAndroid) return;
    api
      .listInstalledApps()
      .then((list) => setInstalled(new Set(list.map((e) => e.packageName))))
      .catch(() => setInstalled(null));
  }, []);
  useEffect(() => {
    if (active) refreshInstalled();
  }, [active, refreshInstalled]);

  // 4) Volta do emulador: registra a sessão do jogo que estava rodando e mostra o fim da sessão.
  useEffect(() => {
    if (!api.isAndroid) return;
    const listener = api.onGameExited((e) => {
      const running = store.takeRunning();
      if (!running || running.path !== e.romPath) return;
      const game = running.game ?? running.path;
      const find = (path: string) => libraryRef.current?.flatMap((sg) => sg.games).find((x) => x.path === path);
      const title = (path: string) => {
        const g = find(path);
        return g ? titleOf(g) : displayTitle(path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? path);
      };
      const plays = store.recordSession(game, running.system, e.durationMs, e.startedAt, e.endedAt);
      setPlays(plays);
      const since = store.weekStart(e.endedAt);
      const week = store.loadSessions().filter((s) => s.endedAt >= since);
      setOpening(null);
      setEnded({
        game,
        system: running.system,
        title: title(game),
        rom: running.path,
        startedAt: e.startedAt,
        endedAt: e.endedAt,
        durationMs: e.durationMs,
        totalMs: plays[game].totalMs,
        sessions: plays[game].sessions,
        week: { ms: week.reduce((t, s) => t + store.sessionMs(s), 0), games: new Set(week.map((s) => s.game)).size },
        cover: find(game)?.media.cover ?? undefined,
        emuId: running.emuId,
        emuName: running.emuName,
        names: running.names,
        serials: store.serialsOf(game),
      });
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
    const make = (id: string, name: string, subtitle: string, all: Entry[], def?: SystemDef): Shelf => {
      const sorted = order(all);
      return { id, name, subtitle, def, all: sorted, games: sorted.filter((g) => passes(g, filters[id])) };
    };
    for (const sg of library) {
      const def = systemById(sg.id);
      if (!def) continue;
      const games = sg.games.map((g) => ({ ...g, system: sg.id })).filter((g) => prefs.showHidden || !hidden.has(g.path));
      if (games.length === 0 && !prefs.showEmpty) continue;
      favorites.push(...games.filter((g) => favs.has(g.path)));
      list.push(make(def.id, def.name, `${def.maker} · ${def.year}`, games, def));
    }
    if (favorites.length) list.unshift(make(FAVS, "Favoritos", "Os jogos que você marcou", favorites));
    return list;
  }, [library, plays, favs, hidden, filters, prefs.sort, prefs.showHidden, prefs.showEmpty]);

  // Depois do scrape ou da troca de capa, o nome pode mudar e o jogo mudar de lugar na ordem:
  // segue o jogo pelo caminho para os Detalhes continuarem nele, já com o nome e as artes novas.
  const follow = useRef<{ path: string; before: api.SystemGames[] | null } | null>(null);
  useEffect(() => {
    // Só depois que a varredura nova chegar (a biblioteca mudou).
    if (!follow.current || !library || library === follow.current.before) return;
    const path = follow.current.path;
    follow.current = null;
    const i = shelves.find((s) => s.id === nav.system)?.games.findIndex((g) => g.path === path) ?? -1;
    if (i >= 0 && i !== nav.game) setNav((n) => ({ ...n, game: i }));
    const fresh = library.flatMap((sg) => sg.games.map((g) => ({ ...g, system: sg.id }))).find((g) => g.path === path);
    if (fresh) setCollGame((c) => (c && c.path === path ? { ...c, ...fresh } : c));
  }, [library, shelves, nav.system, nav.game]);
  /** Imagens trocadas no mesmo caminho: muda a URL para a tela não mostrar a antiga do cache. */
  const refreshGame = (g: Entry) => {
    for (const p of [g.media.cover, g.media.fanart, g.media.screenshot, g.media.marquee, g.media.titlescreen]) if (p) api.fileChanged(p);
    follow.current = { path: g.path, before: library };
    scan();
  };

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

  /** Jogo de vários discos abre sempre no disco 1 (`path`); a troca de disco fica no emulador. */
  const play = (g: Entry) => {
    const def = systemById(g.system);
    if (!def) return;
    const ch = chosenOption(def, prefs, g.path);
    const l = launcherOf(def, ch.id);
    if (l.kind === "soon") return flash(`${def.name} abre pelo ${l.emulator}, que ainda não abre pelo Iserlohn. Por enquanto, use o próprio emulador.`);
    // Primeira vez do sistema com mais de um app instalado que abre o jogo: pergunta (9b).
    const apps = new Set(optionsFor(def).filter((o) => installedPackage(o.app, installed)).map((o) => o.app.id));
    if (!ch.explicit && installed && apps.size >= 2) {
      sound("ok");
      return setEmuPick({ game: g, mode: "play" });
    }
    start(g, l, ch.perGame);
  };
  /** Abre a tela "Abrindo" com o emulador resolvido, ou a 9c se ele não estiver instalado. */
  const start = (g: Entry, l: Launcher, perGame = false) => {
    if (l.kind === "soon") return;
    const pkg = installedPackage(l.app, installed);
    if (!pkg) {
      sound("back");
      return setEmuMissing({ game: g, app: l.app, perGame });
    }
    sound("ok");
    const emu = emuOf(g, l);
    setOpening({ game: g, rom: g.path, l, pkg, op: { emulator: l.app.name, packageName: pkg, core: l.kind === "retroarch" ? l.core : undefined, emuId: emu.id, names: emu.names, serials: store.serialsOf(g.path), discs: g.discs ?? undefined } });
  };
  /** Chamado pela tela "Abrindo" depois de conferir o save e o emulador. Erro aparece na própria tela. */
  const launch = async (g: Entry, rom: string, l: Launcher, pkg: string) => {
    if (!api.isAndroid) throw "abrir jogos por aqui só funciona no Android por enquanto";
    try {
      if (l.kind !== "soon") store.setRunning(rom, g.system, g.path, emuOf(g, l));
      if (l.kind === "retroarch") await api.launchRetroArch(pkg, rom, l.core, prefs.closeEmulator);
      else if (l.kind === "app") {
        const x = l.app.launch;
        await api.launchIntent({ packageName: pkg, activity: x.activity, action: x.action, category: x.category, data: x.data, extras: x.extras, romPath: rom, closeOnExit: prefs.closeEmulator });
      }
    } catch (e) {
      store.takeRunning();
      throw e;
    }
  };
  /** Guarda a escolha de emulador: para o sistema todo ou só para o jogo (exceção). */
  const chooseEmulator = (system: string, option: string, rom?: string) => {
    setPrefs((p) => {
      if (rom) return { ...p, gameEmulators: { ...p.gameEmulators, [rom]: option } };
      const cores = { ...p.cores };
      delete cores[system];
      return { ...p, cores, emulators: { ...p.emulators, [system]: option } };
    });
  };
  const installEmulator = (m: Manifest) => {
    if (!m.install) return flash(`Instale o ${m.name} pela loja de apps.`);
    if (!api.isAndroid) return flash(`Baixe o ${m.name} em ${m.install}`);
    api.openUrl(m.install).catch((e) => flash(`Não abriu a página do ${m.name}: ${e}`));
  };
  /** Tela 9: lê de novo os apps, a BIOS e a permissão. */
  const openEmulators = () => {
    refreshInstalled();
    setEmuScreen({ at: Date.now() });
    // A pasta comum (games/BIOS, como no ES-DE) e as pastas de cada emulador (manifestos).
    const shared = store.romsDirsOf(folders).map((d) => `${d}/BIOS`);
    if (api.isAndroid) {
      api.findBios(allBiosDirs(shared)).then((scan) => setBios({ scan, shared })).catch(() => setBios({ scan: [], shared }));
      api.storageAccess(false).then(setStorageOk).catch(() => setStorageOk(null));
    } else setBios({ scan: [], shared });
  };

  /**
   * Scraper: passa pelos jogos sem capa ou sem print (e sem fanart e logo, se houver chave),
   * um por vez, e lê a biblioteca de novo no fim para as artes aparecerem.
   */
  const runScrape = async (retry: boolean) => {
    if (!library || scrape?.running) return;
    if (!api.isAndroid) return flash("O scraper só roda no aparelho por enquanto.");
    const sig = store.scraperSignature(keys);
    const extra = !!keys.steamgriddb || store.hasIgdb(keys);
    // Descrição, ano e gênero: só o IGDB traz (o RetroAchievements traz só o nome oficial).
    const metaOn = store.hasIgdb(keys);
    const missed = retry ? {} : store.loadScrapeMissed();
    const jobs = library.flatMap((sg) =>
      sg.games
        .map((g) => {
          const want: api.ScrapeRequest["want"] = [];
          if (!g.media.cover) want.push("cover");
          if (!g.media.screenshot) want.push("screenshot");
          if (extra && !g.media.fanart) want.push("fanart");
          if (extra && !g.media.marquee) want.push("marquee");
          if (metaOn && !g.meta?.desc) want.push("meta");
          return { g, system: sg.id, want };
        })
        .filter((j) => j.want.length && missed[j.g.path] !== sig),
    );
    if (!jobs.length) return flash(retry ? "Nenhum jogo está sem arte." : "Nada novo para baixar. Para procurar de novo os que faltaram, use Tentar de novo.");
    stopScrape.current = false;
    let got = 0;
    let error: string | undefined;
    const nextMissed = { ...store.loadScrapeMissed() };
    const review = store.loadScrapeReview();
    for (let i = 0; i < jobs.length; i++) {
      if (stopScrape.current) break;
      const { g, system, want } = jobs[i];
      setScrape({ running: true, done: i, total: jobs.length, current: titleOf(g), got });
      try {
        const r = await api.scrapeGame({
          system,
          stem: g.stem,
          romPath: g.path,
          title: titleOf(g),
          want,
          ...store.scraperAuth(keys),
        });
        got += r.got.length;
        // Com erro (sem rede, fonte fora do ar) não dá para dizer que ninguém tem: tenta na próxima.
        if (r.missed.length && !r.errors.length) nextMissed[g.path] = sig;
        else delete nextMissed[g.path];
        // Sem capa, ou com arte de uma busca que trouxe outro nome: vai para a lista de revisar.
        const hasCover = !!g.media.cover || r.got.some((x) => x.startsWith("cover:"));
        if (!hasCover && !r.errors.length) review[g.path] = { why: "missed", note: "Nenhuma fonte achou a capa", at: Date.now() };
        else if (r.unsure.length) review[g.path] = { why: "unsure", note: `Veio de uma busca pelo nome: ${r.unsure.join(" · ")}`, at: Date.now() };
        else if (hasCover && review[g.path]?.why === "missed") delete review[g.path];
        // Erro de credencial ou de cota: para logo, senão repete em todos os jogos.
        const fatal = r.errors.find((e) => /recusou|cota|limite/.test(e));
        if (fatal) {
          error = fatal;
          break;
        }
        if (r.errors.length) error = r.errors[r.errors.length - 1];
      } catch (e) {
        error = String(e);
      }
    }
    store.saveScrapeMissed(nextMissed);
    store.saveScrapeReview(review);
    setReviewCount(Object.keys(review).length);
    setScrape({ running: false, done: jobs.length, total: jobs.length, current: "", got, error, review: Object.keys(review).length });
    if (got) scan();
  };

  /** "Baixar artes" nos detalhes: procura todas as artes deste jogo, mesmo as que já existem. */
  const [scrapingOne, setScrapingOne] = useState("");
  const scrapeReq = (g: Entry, source: api.ScrapeSource, query: string, pick?: api.Candidate): api.ScrapeRequest => {
    const extra = !!keys.steamgriddb || store.hasIgdb(keys);
    return {
      system: g.system,
      stem: g.stem,
      romPath: g.path,
      title: titleOf(g),
      want: source || pick ? ["cover", "screenshot", "titlescreen", "fanart", "marquee", "meta"] : extra ? ["cover", "screenshot", "fanart", "marquee", "meta"] : ["cover", "screenshot", "meta"],
      ...store.scraperAuth(keys),
      source,
      query,
      pick: pick ?? null,
    };
  };
  /** Tela Capas: o que as fontes têm, e a troca da capa pela escolhida. */
  const coversOf = (g: Entry) =>
    api.isAndroid ? api.coverOptions(scrapeReq(g, "", "")) : Promise.reject("O scraper só roda no aparelho por enquanto.");
  const setCoverOf = async (g: Entry, c: api.CoverOption) => {
    try {
      await api.setCover(g.system, g.stem, c.url, c.name);
      flash(c.name && c.name !== titleOf(g) ? `Capa trocada · agora se chama ${c.name}` : `${titleOf(g)}: capa trocada`);
      refreshGame(g);
      return true;
    } catch (e) {
      flash(`Não trocou a capa: ${e}`);
      return false;
    }
  };
  /** Busca por nome para a lista de resultados dos Detalhes. */
  const findOne = (g: Entry, source: api.ScrapeSource, query: string) =>
    api.isAndroid ? api.scrapeSearch(scrapeReq(g, source, query)) : Promise.reject("O scraper só roda no aparelho por enquanto.");
  const scrapeOne = async (g: Entry, source: api.ScrapeSource, query: string, pick?: api.Candidate): Promise<boolean> => {
    if (scrapingOne) return false;
    if (!api.isAndroid) {
      flash("O scraper só roda no aparelho por enquanto.");
      return false;
    }
    const extra = !!keys.steamgriddb || store.hasIgdb(keys);
    setScrapingOne(g.path);
    sound("ok");
    try {
      const r = await api.scrapeGame(scrapeReq(g, source, query, pick));
      const names: Record<string, string> = { cover: "capa", screenshot: "print", fanart: "fanart", marquee: "logo", titlescreen: "tela de título", meta: "descrição" };
      const got = r.got.map((x) => names[x.split(":")[0]] ?? x);
      if (got.length) {
        flash(`${titleOf(g)}: ${got.join(", ")} baixad${got.length > 1 ? "os" : "o"}`);
        // Baixou por escolha da pessoa: sai da lista de revisar.
        const review = store.loadScrapeReview();
        if (review[g.path]) {
          delete review[g.path];
          store.saveScrapeReview(review);
          setReviewCount(Object.keys(review).length);
        }
        refreshGame(g);
        return true;
      }
      flash(r.errors[0] ? `Não baixou: ${r.errors[0]}` : `Nenhuma fonte tem artes de ${titleOf(g)}${extra ? "" : ". Com a chave do SteamGridDB, dá para buscar fanart e logo"}`);
    } catch (e) {
      flash(`Não baixou: ${e}`);
    } finally {
      setScrapingOne("");
    }
    return false;
  };

  const toggleHidden = (g: Entry) => {
    const next = new Set(hidden);
    const hide = !next.has(g.path);
    if (hide) next.add(g.path);
    else next.delete(g.path);
    store.saveHidden(next);
    setHidden(next);
    flash(hide ? `${titleOf(g)} foi escondido. Para ver de novo: Configurações, Mostrar jogos escondidos.` : `${titleOf(g)} voltou para a lista`);
  };

  /** Opções da lista de jogos (Select): ordem, filtros e esconder o jogo. */
  const menuRows = (): MenuRow[] => {
    if (!shelf) return [];
    const f = filters[shelf.id] ?? {};
    const setF = (next: Filter) => {
      setFilters({ ...filters, [shelf.id]: next });
      setNav({ ...nav, game: 0 });
    };
    const genres = uniq(shelf.all.map(genreOf));
    // Décadas que existem dentro do gênero escolhido, para o filtro nunca deixar a lista vazia.
    const decades = uniq(shelf.all.filter((g) => passes(g, { genre: f.genre })).map(decadeOf));
    const sorts: store.Sort[] = ["az", "played", "recent"];
    const rows: MenuRow[] = [
      {
        label: "Ordem",
        value: store.SORT_LABEL[prefs.sort],
        change: (d) => {
          setPrefs({ ...prefs, sort: cycle(sorts, prefs.sort, d) });
          setNav({ ...nav, game: 0 });
        },
      },
    ];
    if (genres.length)
      rows.push({
        label: "Gênero",
        value: f.genre ?? "Todos",
        change: (d) => {
          const genre = cycle<string | undefined>([undefined, ...genres], f.genre, d);
          const ok = shelf.all.some((g) => passes(g, { genre, decade: f.decade }));
          setF({ genre, decade: ok ? f.decade : undefined });
        },
      });
    if (decades.length)
      rows.push({
        label: "Década",
        value: f.decade ? `anos ${f.decade.slice(2)}` : "Todas",
        change: (d) => setF({ ...f, decade: cycle<string | undefined>([undefined, ...decades], f.decade, d) }),
      });
    if (f.genre || f.decade) rows.push({ label: "Tirar os filtros", act: () => setF({}) });
    if (game)
      rows.push({
        label: hidden.has(game.path) ? "Mostrar este jogo de novo" : "Esconder este jogo",
        act: () => {
          toggleHidden(game);
          setMenu(false);
        },
      });
    return rows;
  };

  // Proteção de tela: parado o tempo escolhido, com o app na frente e nada aberto por cima.
  useEffect(() => {
    if (!prefs.screensaver) return;
    const touch = () => (lastInput.current = Date.now());
    window.addEventListener("pointerdown", touch);
    const t = window.setInterval(() => {
      if (!active || viewer || menu || settings || debug || opening || ended || coll || startMenu) return touch();
      if (Date.now() - lastInput.current > prefs.screensaver * 60000) setSaver(true);
    }, 5000);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("pointerdown", touch);
    };
  }, [prefs.screensaver, viewer, menu, settings, debug, active, opening, ended, coll, startMenu]);

  // Miniaturas de todos os sistemas, uma por vez, por trás: a primeira visita a um sistema já fica rápida.
  useEffect(() => {
    if (!library || !api.isAndroid) return;
    let stop = false;
    const covers = library.flatMap((sg) => sg.games.map((g) => g.media.cover).filter((c): c is string => !!c));
    const run = async () => {
      await new Promise((r) => setTimeout(r, 3000));
      for (const c of covers) {
        if (stop) return;
        if (document.hidden) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        await warmThumb(c, TILE_W);
      }
    };
    run();
    return () => {
      stop = true;
    };
  }, [library]);

  // Coleções: todos os jogos (menos os escondidos) e as ações das suas coleções.
  const entries = useMemo<Entry[]>(
    () => (library ?? []).flatMap((sg) => sg.games.map((g) => ({ ...g, system: sg.id }))).filter((g) => systemById(g.system) && (prefs.showHidden || !hidden.has(g.path))),
    [library, hidden, prefs.showHidden],
  );
  const putCollections = (next: store.Collection[]) => {
    store.saveCollections(next);
    setCollections(next);
  };
  const editColl = (id: string, f: (c: store.Collection) => store.Collection) => putCollections(collections.map((c) => (c.id === id ? f(c) : c)));
  const collRows = (id: string): MenuRow[] => {
    const c = collections.find((x) => x.id === id);
    if (!c) return [];
    const f = collMenu?.focused;
    const rows: MenuRow[] = [{ label: "Renomear", act: () => (setCollMenu(null), setNaming({ mode: "rename", id })) }];
    if (f)
      rows.push({
        label: `Tirar ${titleOf(f)} da coleção`,
        act: () => {
          editColl(id, (x) => ({ ...x, games: x.games.filter((p) => p !== f.path) }));
          setCollMenu(null);
          flash(`${titleOf(f)} saiu de ${c.name}`);
        },
      });
    rows.push({
      label: collMenu?.confirm ? "Aperte A de novo para apagar" : "Apagar a coleção",
      act: () => {
        if (!collMenu?.confirm) return setCollMenu({ ...collMenu, confirm: true });
        putCollections(collections.filter((x) => x.id !== id));
        setCollMenu(null);
        setColl({ id: null });
        flash(`A coleção ${c.name} foi apagada. Os jogos continuam na biblioteca.`);
      },
    });
    return rows;
  };

  /** Jogo com extras abertos: o dos detalhes de uma coleção ou o da grade. */
  const vGame = collGame ?? game;
  const openExtras = () => {
    if (!vGame?.media.extras.length) return;
    sound("ok");
    setViewer({ i: 0, page: 0, pages: 0 });
  };

  // ---------------------------------------------------------------- Loja (Explorar)
  const [tab, setTabState] = useState<store.Tab>(store.loadTab);
  const setTab = (t: store.Tab) => {
    store.saveTab(t);
    setTabState(t);
  };
  const [storeStack, setStoreStack] = useState<StoreView[]>([]);
  const pushStore = (v: StoreView) => setStoreStack((s) => [...s, v]);
  const popStore = () => setStoreStack((s) => s.slice(0, -1));
  const [catalogs, setCatalogs] = useState<Record<string, api.Catalog>>({});
  const [catLoading, setCatLoading] = useState<string[]>([]);
  const catRequested = useRef(new Set<string>());
  const catQueue = useRef<string[]>([]);
  const catBusy = useRef(false);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  /** Monta (ou lê do cache) o catálogo de uma plataforma. Um de cada vez, para não pesar no aparelho. */
  const loadCatalog = useCallback((system: string) => {
    if (catRequested.current.has(system)) return;
    catRequested.current.add(system);
    catQueue.current.push(system);
    setCatLoading((l) => [...l, system]);
    if (catBusy.current) return;
    catBusy.current = true;
    (async () => {
      while (catQueue.current.length) {
        const s = catQueue.current[0];
        const k = keysRef.current;
        try {
          const c = await api.catalog(s, store.hasIgdb(k) ? k.igdb : null);
          setCatalogs((m) => ({ ...m, [s]: c }));
        } catch {
          // Sem rede: tenta de novo na próxima vez que o Explorar abrir.
          catRequested.current.delete(s);
        }
        catQueue.current.shift();
        setCatLoading((l) => l.filter((x) => x !== s));
      }
      catBusy.current = false;
    })();
  }, []);
  /** Configurações, Loja: monta de novo o catálogo de cada plataforma já carregada. */
  const [catRefreshing, setCatRefreshing] = useState<string[]>([]);
  const refreshCatalogs = async () => {
    const list = Object.keys(catalogs);
    if (!list.length) return flash("Abra o Explorar uma vez para montar o catálogo.");
    setCatRefreshing(list);
    let failed = 0;
    for (const s of list) {
      const k = keysRef.current;
      try {
        const c = await api.catalog(s, store.hasIgdb(k) ? k.igdb : null, true);
        setCatalogs((m) => ({ ...m, [s]: c }));
      } catch {
        failed++;
      }
      setCatRefreshing((l) => l.filter((x) => x !== s));
    }
    flash(failed ? `Catálogo atualizado, menos ${failed} ${failed === 1 ? "plataforma" : "plataformas"} (sem rede?)` : "Catálogo atualizado");
  };
  const [sendingPending, setSendingPending] = useState(false);
  const sendPending = async () => {
    setSendingPending(true);
    await refreshCloud();
    setSendingPending(false);
    const left = store.loadPending().length;
    flash(left ? `${left} ${left === 1 ? "save continua" : "saves continuam"} na fila: o servidor não respondeu` : "Saves enviados ao servidor");
  };
  const librarySystems = useMemo(() => (library ?? []).filter((sg) => sg.games.length).map((sg) => sg.id), [library]);
  useEffect(() => {
    if (tab !== "explore" && !storeStack.length) return;
    for (const s of librarySystems) if (CATALOG_SYSTEMS.includes(s)) loadCatalog(s);
  }, [tab, storeStack.length, librarySystems, loadCatalog]);

  const ownIdx = useMemo(() => ownedIndex(library, titleOf as (g: never) => string), [library]);
  const owned = useCallback((g: api.CatalogGame) => ownedOf(ownIdx, g), [ownIdx]);
  const entryOf = (o?: Owned) => (o ? entries.find((e) => e.path === o.path) : undefined);

  // Lista de desejos: guardada no aparelho e, com servidor, igual em todos os aparelhos.
  const [wishes, setWishes] = useState(store.loadWishlist);
  const wished = useMemo(() => new Set(wishes.map((w) => w.game.id)), [wishes]);
  const syncWishes = useCallback(async () => {
    const c = store.syncCfg(store.loadPrefs());
    if (!c) return;
    try {
      const ops = store.loadWishOps();
      const local = store.loadWishlist();
      for (const [id, op] of Object.entries(ops)) {
        const item = local.find((w) => w.game.id === id)?.game ?? null;
        if (op === "add" && !item) {
          delete ops[id];
          continue;
        }
        if (!(await api.wishlistSet(c, id, op === "add" ? item : null))) return;
        delete ops[id];
        store.saveWishOps(ops);
      }
      const remote = await api.wishlistGet(c);
      if (!remote) return;
      const merged: store.Wish[] = remote.map((w) => ({ game: w.item, addedAt: w.added_at ? Date.parse(w.added_at) : Date.now() }));
      merged.sort((a, b) => b.addedAt - a.addedAt);
      store.saveWishlist(merged);
      setWishes(merged);
    } catch {
      // Erro do servidor: a lista local continua valendo e a fila espera a próxima.
    }
  }, []);
  useEffect(() => {
    if (active && server.url && !cloudOff) syncWishes();
  }, [active, server, cloudOff, syncWishes]);
  const toggleWish = (g: api.CatalogGame) => {
    const has = wished.has(g.id);
    const next = has ? wishes.filter((w) => w.game.id !== g.id) : [{ game: g, addedAt: Date.now() }, ...wishes];
    store.saveWishlist(next);
    setWishes(next);
    const ops = store.loadWishOps();
    ops[g.id] = has ? "remove" : "add";
    store.saveWishOps(ops);
    flash(has ? `${g.title} saiu da lista de desejos` : `${g.title} foi para a lista de desejos`);
    syncWishes();
  };

  // Desejo pronto pra jogar: a ROM de um jogo da lista apareceu na biblioteca. Avisa uma vez.
  useEffect(() => {
    if (!library) return;
    const ready = wishes.filter((w) => owned(w.game)).map((w) => w.game);
    const seen = new Set(store.loadWishReady());
    const fresh = ready.filter((g) => !seen.has(g.id));
    if (!fresh.length) {
      store.saveWishReady(ready.map((g) => g.id));
      return;
    }
    const names = fresh.map((g) => g.title);
    const t = window.setTimeout(() => {
      store.saveWishReady(ready.map((g) => g.id));
      flash(
        names.length === 1
          ? `${names[0]}, da sua lista de desejos, já está na biblioteca. Pronto pra jogar!`
          : `${names.length} jogos da lista de desejos já estão na biblioteca: ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`,
      );
    }, 1200);
    return () => window.clearTimeout(t);
    // Só quando a biblioteca ou a lista mudam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, wishes, owned]);

  /** Vai para o jogo na grade da Biblioteca (e abre os detalhes, se pedido). */
  const goToGame = (g: Entry, openDetails = false) => {
    const sh = shelves.find((s) => s.id === g.system && s.games.some((x) => x.path === g.path)) ?? shelves.find((s) => s.games.some((x) => x.path === g.path));
    if (!sh) return flash(`${titleOf(g)} está escondido ou fora do filtro da biblioteca.`);
    setStoreStack([]);
    setTab("library");
    setNav({ screen: "games", system: sh.id, game: sh.games.findIndex((x) => x.path === g.path) });
    if (openDetails) setDetails(true);
  };

  // "Continue de onde parou": o último jogo aberto que ainda está na biblioteca.
  const lastPlayed = useMemo(() => {
    let best: Entry | undefined;
    for (const e of entries) if (plays[e.path] && (!best || plays[e.path].lastAt > plays[best.path].lastAt)) best = e;
    return best;
  }, [entries, plays]);
  const hero: Hero | undefined = lastPlayed && {
    title: titleOf(lastPlayed),
    system: lastPlayed.system,
    cover: lastPlayed.media.cover,
    shot: lastPlayed.media.fanart ?? lastPlayed.media.screenshot ?? lastPlayed.media.titlescreen,
    playtime: `${store.formatPlaytime(plays[lastPlayed.path].totalMs)} jogadas`,
    when: `Jogado ${store.formatWhen(plays[lastPlayed.path].lastAt)}`,
    note: !server.url
      ? "O save fica neste aparelho. Ligue o servidor nas Configurações para abrir em qualquer aparelho."
      : wrongToken
        ? "O servidor recusou o token. Confira nas Configurações."
        : cloudOff
        ? "O servidor está fora do ar agora. O save vai para ele quando voltar."
        : "Os saves vão para o servidor ao fechar o jogo. Abre em qualquer aparelho.",
  };
  const catalogList = useMemo(
    () => librarySystems.map((s) => catalogs[s]).filter((c): c is api.Catalog => !!c && c.games.length > 0),
    [catalogs, librarySystems],
  );
  const storeShelves = useMemo(
    () =>
      buildShelves({
        catalogs: catalogList,
        owned,
        wished,
        last: lastPlayed && { title: titleOf(lastPlayed), system: lastPlayed.system },
        onMore: (system) => pushStore({ kind: "search", system }),
      }),
    [catalogList, owned, wished, lastPlayed],
  );

  useInput((a: Action) => {
    lastInput.current = Date.now();
    if (saver) return setSaver(false);
    if (debug || settings || menu || opening || ended || setup || emuPick || emuMissing || conflict || history) return;
    if (viewer && vGame) {
      const n = vGame.media.extras.length;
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
    // A loja (Explorar e as telas dela) cuida dos próprios botões.
    if (details || startMenu || coll || storeStack.length || tab === "explore") return;
    if (a === "start") {
      sound("ok");
      return setStartMenu(true);
    }
    if (!shelf) return;
    if (nav.screen === "systems") {
      if (a === "left") moveShelf(-1);
      else if (a === "right") moveShelf(1);
      else if (a === "l1") {
        sound("move");
        setTab("explore");
      }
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
      else if (a === "y" && game) {
        sound("ok");
        setDetails(true);
      } else if (a === "x" && game) toggleFav(game);
      else if (a === "select") {
        sound("ok");
        setLetter("");
        setMenu(true);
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

  // 9b: escolher o emulador (ao jogar pela primeira vez no sistema, ou pelo "Trocar emulador").
  const pickDef = emuPick ? systemById(emuPick.game.system) : undefined;
  const emuPickerEl = emuPick && pickDef && (
    <EmuPicker
      key={emuPick.game.path}
      def={pickDef}
      title={titleOf(emuPick.game)}
      cover={emuPick.game.media.cover}
      prefs={prefs}
      rom={emuPick.game.path}
      installed={installed}
      mode={emuPick.mode}
      sound={sound}
      onInstall={installEmulator}
      onCancel={() => setEmuPick(null)}
      onConfirm={(option, scope) => {
        const { game: g, mode } = emuPick;
        setEmuPick(null);
        if (scope === "game") chooseEmulator(g.system, option, g.path);
        else {
          // Para o sistema todo: a exceção antiga deste jogo deixa de valer.
          chooseEmulator(g.system, option);
          setPrefs((p) => {
            if (!p.gameEmulators[g.path]) return p;
            const ge = { ...p.gameEmulators };
            delete ge[g.path];
            return { ...p, gameEmulators: ge };
          });
        }
        const l = launcherOf(pickDef, option);
        if (mode === "play") start(g, l, scope === "game");
        else flash(`${scope === "game" ? titleOf(g) : `Os jogos de ${pickDef.name}`} agora ${scope === "game" ? "abre" : "abrem"} no ${launcherLabel(l)}`);
      }}
    />
  );

  if (emuMissing) {
    const g = emuMissing.game;
    const def = systemById(g.system);
    if (def)
      return (
        <Stage>
          <EmuMissing
            def={def}
            title={titleOf(g)}
            cover={g.media.cover}
            app={emuMissing.app}
            perGame={emuMissing.perGame}
            installed={installed}
            sound={sound}
            onInstall={() => installEmulator(emuMissing.app)}
            onBack={() => setEmuMissing(null)}
            onUse={(option) => {
              setEmuMissing(null);
              chooseEmulator(g.system, option);
              start(g, launcherOf(def, option));
            }}
          />
          {toast && <div className="toast">{toast}</div>}
        </Stage>
      );
  }

  if (settings && emuScreen) {
    const byPath = new Map((library ?? []).flatMap((sg) => sg.games.map((g) => [g.path, { ...g, system: sg.id }] as const)));
    const exceptions: Record<string, { title: string; option: string }[]> = {};
    for (const [path, option] of Object.entries(prefs.gameEmulators)) {
      const g = byPath.get(path);
      const def = g && systemById(g.system);
      if (!g || !def) continue;
      (exceptions[g.system] ??= []).push({ title: titleOf(g), option: launcherLabel(launcherOf(def, option)) });
    }
    const withGames = new Set((library ?? []).filter((sg) => sg.games.length).map((sg) => sg.id));
    const systems = SYSTEMS.filter((d) => withGames.has(d.id) || prefs.showEmpty || !library);
    return (
      <Stage>
        <EmulatorsScreen
          systems={systems.length ? systems : SYSTEMS}
          prefs={prefs}
          installed={installed}
          bios={bios}
          storageOk={storageOk}
          deviceName={prefs.deviceName}
          checkedAt={emuScreen.at}
          exceptions={exceptions}
          onChoose={(system, option) => {
            const def = systemById(system);
            chooseEmulator(system, option);
            if (def) flash(`Os jogos de ${def.name} agora abrem no ${launcherLabel(launcherOf(def, option))}`);
          }}
          onClearExceptions={(system) =>
            setPrefs((p) => ({ ...p, gameEmulators: Object.fromEntries(Object.entries(p.gameEmulators).filter(([path]) => byPath.get(path)?.system !== system)) }))
          }
          onInstall={installEmulator}
          onAccess={() => api.storageAccess(true).catch(() => {})}
          onClose={() => setEmuScreen(null)}
          sound={sound}
        />
        {toast && <div className="toast">{toast}</div>}
      </Stage>
    );
  }

  if (settings && reviewing) {
    const items = store.loadScrapeReview();
    const byPath = new Map((library ?? []).flatMap((sg) => sg.games.map((g) => [g.path, { ...g, system: sg.id }] as const)));
    const list = Object.entries(items)
      .map(([path, it]) => ({ g: byPath.get(path), ...it }))
      .filter((x): x is ReviewEntry<Entry> => !!x.g)
      .sort((a, b) => titleOf(a.g).localeCompare(titleOf(b.g), "pt-BR"));
    return (
      <Stage>
        <Review
          items={list}
          titleOf={titleOf}
          keys={{ sgdb: !!keys.steamgriddb, ra: !!keys.ra, igdb: store.hasIgdb(keys) }}
          scraping={scrapingOne}
          onFind={(g, src, q) => findOne(g, src, q)}
          onScrape={(g, src, q, pick) => scrapeOne(g, src, q, pick)}
          onIgnore={(g) => {
            const r = store.loadScrapeReview();
            delete r[g.path];
            store.saveScrapeReview(r);
            setReviewCount(Object.keys(r).length);
          }}
          onClose={() => setReviewing(false)}
          sound={sound}
        />
        {toast && <div className="toast">{toast}</div>}
      </Stage>
    );
  }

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
          scrape={scrape}
          keys={keys}
          onKeys={(k) => {
            store.saveScraperKeys(k);
            setKeys(k);
          }}
          onScrape={runScrape}
          onStopScrape={() => (stopScrape.current = true)}
          onClearScraped={() =>
            api
              .clearScraped()
              .then(() => {
                store.saveScrapeMissed({});
                store.saveScrapeReview({});
                setReviewCount(0);
                flash("As artes baixadas foram apagadas.");
                scan();
              })
              .catch((e) => flash(`Não apagou: ${e}`))
          }
          review={reviewCount}
          onReview={() => setReviewing(true)}
          onEmulators={openEmulators}
          server={server}
          onServer={(sv) => {
            store.saveServer(sv);
            setServer(store.loadServer());
          }}
          pending={{ titles: store.loadPending().map((p) => p.game.title), sending: sendingPending, onSend: sendPending }}
          catalog={{
            systems: Object.keys(catalogs).length,
            builtAt: Object.keys(catalogs).length ? Math.min(...Object.values(catalogs).map((c) => c.builtAtMs)) : undefined,
            refreshing: catRefreshing,
            onRefresh: refreshCatalogs,
          }}
          onSetup={() => {
            setSettings(false);
            setSetup({ step: 0 });
          }}
          onClose={() => setSettings(false)}
          sound={sound}
        />
        {toast && <div className="toast">{toast}</div>}
      </Stage>
    );
  }

  if (setup && access) {
    return (
      <Stage>
        <Setup
          initialName={prefs.deviceName}
          initialDirs={store.romsDirsOf(folders)}
          startStep={setup.step}
          sound={sound}
          onDone={({ deviceName, romsDirs }) => {
            setPrefs({ ...prefs, deviceName });
            saveFolders({ ...folders, romsDir: romsDirs[0] ?? "", extraRoms: romsDirs.slice(1) });
            store.saveSetupDone();
            setSetup(null);
            setNav({ screen: "systems", system: "", game: 0 });
          }}
        />
      </Stage>
    );
  }
  if (conflict && cfg) {
    const g = conflict.open.game;
    const ref = gameRef(g, { id: conflict.open.op.emuId, names: conflict.open.op.names, core: conflict.open.op.core });
    return (
      <Stage>
        <Conflict
          title={titleOf(g)}
          cover={g.media.cover}
          fanart={g.media.fanart ?? g.media.screenshot}
          device={prefs.deviceName || "aparelho"}
          report={conflict.report}
          localPlayMs={ownPlays[g.path]?.totalMs}
          sound={sound}
          onCancel={() => setConflict(null)}
          onResolve={async (keep) => {
            const r = await api.syncResolve(cfg, ref, keep);
            if (r.offline) throw "o servidor não respondeu";
            if (r.save === "conflict") return setConflict({ open: conflict.open, report: r });
            setConflict(null);
            // A tela 4 confere de novo (agora em dia) e abre o jogo.
            setOpening({ ...conflict.open });
          }}
        />
      </Stage>
    );
  }
  if (history && cfg) {
    return (
      <Stage>
        <SaveHistory
          title={history.title}
          cfg={cfg}
          game={history.game}
          sound={sound}
          onClose={() => {
            setHistory(null);
            refreshCloud();
          }}
        />
      </Stage>
    );
  }
  if (ended) {
    const again = library?.find((sg) => sg.id === ended.system)?.games.find((g) => g.path === ended.game);
    return (
      <Stage>
        <SessionEnd
          ended={{ ...ended, totalMs: plays[ended.game]?.totalMs ?? ended.totalMs, sessions: plays[ended.game]?.sessions ?? ended.sessions }}
          device={prefs.deviceName}
          sync={
            cfg
              ? {
                  cfg,
                  game: {
                    romPath: ended.game,
                    system: ended.system,
                    title: ended.title,
                    emulator: ended.emuId ?? "retroarch",
                    names: ended.names,
                    serials: store.serialsOf(ended.game),
                    discs: again?.discs ?? undefined,
                    playMs: ended.totalMs,
                    states: prefs.syncStates,
                  },
                }
              : undefined
          }
          onHistory={
            cfg && again
              ? () => {
                  setEnded(null);
                  const g = { ...again, system: ended.system };
                  setHistory({ title: ended.title, game: { ...gameRef(g, { id: ended.emuId ?? "retroarch", names: ended.names ?? [] }), playMs: ended.totalMs } });
                }
              : undefined
          }
          sound={sound}
          onHome={() => {
            setEnded(null);
            refreshCloud();
          }}
          onAgain={() => {
            setEnded(null);
            if (again) play({ ...again, system: ended.system });
          }}
        />
      </Stage>
    );
  }
  if (opening) {
    const g = opening.game;
    return (
      <Stage>
        <Launching
          title={titleOf(g)}
          cover={g.media.cover}
          ratio={systemById(g.system)?.coverRatio ?? 1}
          rom={opening.rom}
          opening={opening.op}
          onLaunch={() => launch(g, opening.rom, opening.l, opening.pkg)}
          onCancel={() => setOpening(null)}
          sync={cfg ? { cfg, game: gameRef(g, { id: opening.op.emuId, names: opening.op.names, core: opening.op.core }) } : undefined}
          onConflict={(report) => {
            setConflict({ open: opening, report });
            setOpening(null);
          }}
          sound={sound}
        />
      </Stage>
    );
  }

  if (coll && library) {
    const open = coll.id;
    const mine = collections.find((c) => c.id === open);
    const name = open === RECENT ? "Jogados recentemente" : open === ALL ? "Todos os jogos" : (mine?.name ?? "");
    const games = open ? collectionGames(open, entries, plays, collections) : [];
    const def = collGame ? systemById(collGame.system) : undefined;
    return (
      <Stage>
        {open === null || (!mine && open !== RECENT && open !== ALL) ? (
          <CollectionsHome
            entries={entries}
            plays={plays}
            collections={collections}
            paused={!!naming || !!emuPick}
            sound={sound}
            onOpen={(id) => setColl({ id })}
            onNew={() => setNaming({ mode: "new" })}
            onBack={() => setColl(null)}
          />
        ) : (
          <CollectionView
            name={name}
            editable={!!mine}
            games={games}
            plays={plays}
            paused={!!(picker || naming || collMenu || collGame || emuPick)}
            sound={sound}
            onGame={(g) => setCollGame(g)}
            onAdd={() => setPicker(true)}
            onEdit={(focused) => setCollMenu({ focused })}
            onBack={() => setColl({ id: null })}
          />
        )}
        {collGame && def && (
          <div className="overlay-screen">
            <Details
              game={collGame}
              title={titleOf(collGame)}
              def={def}
              play={plays[collGame.path]}
              emu={prefs}
              fav={favs.has(collGame.path)}
              paused={!!viewer || !!emuPick}
              videoSound={prefs.videoSound}
              onPlay={() => play(collGame)}
              onCore={() => setEmuPick({ game: collGame, mode: "change" })}
              onExtras={openExtras}
              onScrape={(src, q, pick) => scrapeOne(collGame, src, q, pick)}
              onFind={(src, q) => findOne(collGame, src, q)}
              onCoverOptions={() => coversOf(collGame)}
              onSetCover={(c) => setCoverOf(collGame, c)}
              scrapeKeys={{ sgdb: !!keys.steamgriddb, ra: !!keys.ra, igdb: store.hasIgdb(keys) }}
              ra={{ key: keys.ra, user: keys.raUser }}
              scraping={scrapingOne === collGame.path}
              onFav={() => toggleFav(collGame)}
              cloud={cloud}
              onHistory={cfg ? () => openHistory(collGame) : undefined}
              onBack={() => setCollGame(null)}
              sound={sound}
            />
          </div>
        )}
        {viewer && collGame && collGame.media.extras.length > 0 && (
          <Extras title={titleOf(collGame)} extras={collGame.media.extras} viewer={viewer} onPages={(pages) => setViewer((v) => (v ? { ...v, pages } : v))} />
        )}
        {emuPickerEl}
        {picker && mine && (
          <div className="overlay-screen">
            <GamePicker
              name={mine.name}
              entries={entries}
              selected={new Set(mine.games)}
              sound={sound}
              onToggle={(g) => editColl(mine.id, (c) => ({ ...c, games: c.games.includes(g.path) ? c.games.filter((p) => p !== g.path) : [...c.games, g.path] }))}
              onClose={() => setPicker(false)}
            />
          </div>
        )}
        {collMenu && mine && <Menu title={`${mine.name}: editar`} rows={collRows(mine.id)} onClose={() => setCollMenu(null)} sound={sound} />}
        {naming && (
          <NameEditor
            title={naming.mode === "new" ? "Nova coleção" : "Renomear coleção"}
            initial={naming.mode === "rename" ? (collections.find((c) => c.id === naming.id)?.name ?? "") : ""}
            sound={sound}
            onCancel={() => setNaming(null)}
            onSave={(n) => {
              if (naming.mode === "rename") editColl(naming.id, (c) => ({ ...c, name: n }));
              else {
                const c = { id: `c${Date.now()}`, name: n, games: [], createdAt: Date.now() };
                putCollections([...collections, c]);
                setColl({ id: c.id });
                setPicker(true);
              }
              setNaming(null);
            }}
          />
        )}
        {toast && <div className="toast">{toast}</div>}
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
  // Com a leitura anterior guardada, o app segue com ela enquanto tenta de novo.
  if (error && !library) {
    return (
      <Message title="Algo deu errado">
        <p className="mono">{error}</p>
        <p>Tento de novo sozinho a cada 5 segundos.</p>
        <FolderForm folders={folders} onSave={saveFolders} />
        <button onClick={() => setDebug(true)}>Ferramentas de teste</button>
      </Message>
    );
  }
  if ((!library && store.romsDirsOf(folders).length) || (setup && access === null)) {
    return (
      <Stage>
        <Splash status={access === null ? "Conferindo o acesso aos arquivos…" : "Lendo a biblioteca…"} device={prefs.deviceName || "Odin 3"} />
      </Stage>
    );
  }
  if (!shelf) {
    return (
      <Stage>
        <EmptyLibrary folders={store.romsDirsOf(folders)} scanning={scanning} onRescan={scan} onFolders={() => setSetup({ step: 1 })} sound={sound} />
        {toast && <div className="toast">{toast}</div>}
      </Stage>
    );
  }

  const toSystems = () => setNav({ ...nav, screen: "systems" });
  return (
    <Stage>
      {tab === "explore" ? (
        <Explore
          hero={hero}
          shelves={storeShelves}
          loading={catLoading}
          owned={owned}
          wished={wished}
          syncState={!server.url ? "none" : wrongToken ? "token" : cloudOff ? "off" : "ok"}
          paused={storeStack.length > 0 || !active || !!emuPick || !!viewer}
          menuOpen={startMenu}
          onMenu={() => setStartMenu(!startMenu)}
          onPlayHero={() => lastPlayed && play(lastPlayed)}
          onHeroDetails={() => lastPlayed && goToGame(lastPlayed, true)}
          onOpen={(g, from) => pushStore({ kind: "game", game: g, from })}
          onWish={toggleWish}
          onSearch={() => pushStore({ kind: "search" })}
          onLibrary={() => setTab("library")}
          sound={sound}
        />
      ) : nav.screen === "systems" ? (
        <Systems
          onExplore={() => setTab("explore")}
          menuOpen={startMenu}
          onMenu={() => setStartMenu(!startMenu)}
          shelves={shelves}
          index={shelfIndex}
          plays={plays}
          emu={prefs}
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
          hidden={hidden}
          filter={filters[shelf.id]}
          prefs={prefs}
          paused={!!viewer || !active || !!emuPick || details || storeStack.length > 0}
          onPick={(i) => (i === gameIndex && game ? play(game) : setNav({ ...nav, game: i }))}
          onPlay={() => game && play(game)}
          onDetails={() => setDetails(true)}
          onFav={() => game && toggleFav(game)}
          empty={{ dir: `${folders.romsDir || "games"}/${shelf.id}`, onRescan: scan, onFolders: () => setSetup({ step: 1 }), sound }}
          offline={cloudOff && server.url ? { wrongToken, pending: Math.max(pending, store.loadPending().length) } : undefined}
          onBack={toSystems}
          onMove={(d) => moveShelf(d, "games")}
        />
      )}
      {details && game && shelf && tab === "library" && nav.screen === "games" && systemById(game.system) && (
        <div className="overlay-screen">
          <Details
            game={game}
            title={titleOf(game)}
            def={systemById(game.system)!}
            play={plays[game.path]}
            emu={prefs}
            fav={favs.has(game.path)}
            paused={!!viewer || !!emuPick}
            videoSound={prefs.videoSound}
            onPlay={() => play(game)}
            onCore={() => setEmuPick({ game, mode: "change" })}
            onExtras={openExtras}
            onScrape={(src, q, pick) => scrapeOne(game, src, q, pick)}
              onFind={(src, q) => findOne(game, src, q)}
              onCoverOptions={() => coversOf(game)}
              onSetCover={(c) => setCoverOf(game, c)}
              scrapeKeys={{ sgdb: !!keys.steamgriddb, ra: !!keys.ra, igdb: store.hasIgdb(keys) }}
              ra={{ key: keys.ra, user: keys.raUser }}
            scraping={scrapingOne === game.path}
            onFav={() => toggleFav(game)}
            cloud={cloud}
            onHistory={cfg ? () => openHistory(game) : undefined}
            onBack={() => setDetails(false)}
            sound={sound}
          />
        </div>
      )}
      {viewer && game && game.media.extras.length > 0 && (
        <Extras title={titleOf(game)} extras={game.media.extras} viewer={viewer} onPages={(pages) => setViewer((v) => (v ? { ...v, pages } : v))} />
      )}
      {storeStack.map((v, i) => {
        const top = i === storeStack.length - 1;
        const paused = !top || !active || !!emuPick || startMenu;
        return (
          <div key={i} className="overlay-screen" style={top ? undefined : { visibility: "hidden" }}>
            {v.kind === "game" ? (
              <CatalogPage
                game={v.game}
                from={v.from}
                owned={owned(v.game)}
                wished={wished.has(v.game.id)}
                romsDir={folders.romsDir}
                paused={paused}
                onPlay={() => {
                  const e = entryOf(owned(v.game));
                  if (e) play(e);
                }}
                onLibrary={() => {
                  const e = entryOf(owned(v.game));
                  if (e) goToGame(e);
                }}
                onWish={() => toggleWish(v.game)}
                onBack={popStore}
                sound={sound}
              />
            ) : v.kind === "wishes" ? (
              <Wishlist
                wishes={wishes}
                owned={owned}
                paused={paused}
                onOpen={(g) => pushStore({ kind: "game", game: g, from: "Lista de desejos" })}
                onRemove={(g) => wished.has(g.id) && toggleWish(g)}
                onBack={popStore}
                sound={sound}
              />
            ) : (
              <Search
                catalogs={catalogs}
                loading={catLoading}
                initialSystem={v.system}
                owned={owned}
                wished={wished}
                paused={paused}
                onLoad={loadCatalog}
                onOpen={(g, from) => pushStore({ kind: "game", game: g, from })}
                onBack={popStore}
                sound={sound}
              />
            )}
          </div>
        );
      })}
      {emuPickerEl}
      {startMenu && (
        <StartMenu
          sound={sound}
          onClose={() => setStartMenu(false)}
          onCollections={() => {
            setStartMenu(false);
            setColl({ id: null });
          }}
          wishCount={wishes.length}
          onWishes={() => {
            setStartMenu(false);
            setStoreStack([{ kind: "wishes" }]);
          }}
          onSettings={() => {
            setStartMenu(false);
            setSettings(true);
          }}
        />
      )}
      {menu && shelf && nav.screen === "games" && <Menu title={`${shelf.name}: opções`} rows={menuRows()} onClose={() => setMenu(false)} sound={sound} />}
      {saver && <Screensaver library={library} />}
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

/** O símbolo do Iserlohn: versão simples (anel, direcional e ponto âmbar), feita para tamanhos pequenos. */
function Logo({ size = 30 }: { size?: number }) {
  return <img src="/logo-simples.svg" width={size} height={size} alt="" aria-hidden="true" />;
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
/** Proporção das capas de cada sistema, medida nas próprias capas (caminho -> largura/altura). */
const coverRatios = new Map<string, Map<string, number>>();

function medianRatio(system: string) {
  const all = [...(coverRatios.get(system)?.values() ?? [])].sort((a, b) => a - b);
  return all.length >= 3 ? all[Math.floor(all.length / 2)] : undefined;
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
        <Star size={size === "big" ? 80 : 40} />
      </span>
    );
  }
  return <span className={`console-mark ${size}`}>{shelf.def?.short ?? shelf.name}</span>;
}

function Systems({
  onExplore,
  shelves,
  index,
  plays,
  emu,
  onPick,
  onMove,
  menuOpen,
  onMenu,
}: {
  shelves: Shelf[];
  index: number;
  plays: Record<string, store.PlayRecord>;
  emu: EmuPrefs;
  onPick: (i: number) => void;
  onMove: (d: number) => void;
  menuOpen: boolean;
  onMenu: () => void;
  onExplore: () => void;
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
          <span className="tab-key">L1</span>
          <button type="button" className="tab" onClick={onExplore}>
            Explorar
          </button>
          <span className="tab on">Biblioteca</span>
          <span className="tab-key">R1</span>
        </nav>
        <div className="top-right">
          <button type="button" className={`menu-btn${menuOpen ? " open" : ""}`} onClick={onMenu} aria-label="Menu" aria-expanded={menuOpen}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span className="menu-btn-key">START</span>
          </button>
        </div>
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
                        <span className={`v${c.def.launcher.kind === "soon" ? " warn" : ""}`}>{launcherLabel(launcherFor(c.def, emu))}</span>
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
        <Hint b="START">Menu</Hint>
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
  hidden,
  filter,
  prefs,
  paused,
  onPick,
  onPlay,
  onDetails,
  onFav,
  onBack,
  onMove,
  empty,
  offline,
}: {
  shelf: Shelf;
  shelfPos: number;
  shelfCount: number;
  index: number;
  plays: Record<string, store.PlayRecord>;
  favs: Set<string>;
  hidden: Set<string>;
  filter?: Filter;
  prefs: store.Prefs;
  paused: boolean;
  onPick: (i: number) => void;
  onPlay: () => void;
  onDetails: () => void;
  onFav: () => void;
  onBack: () => void;
  onMove: (d: number) => void;
  /** Sistema sem jogos (17b): pasta onde os jogos deveriam estar e as ações da tela vazia. */
  empty: { dir: string; onRescan: () => void; onFolders: () => void; sound: (s: Sound) => void };
  /** Servidor configurado e fora do ar (17c): a faixa de aviso, com os saves na fila. */
  offline?: { pending: number; wrongToken: boolean };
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

  const header = (
    <header className="topbar games-top">
      <button type="button" className="sq solid" onClick={onBack} aria-label="Voltar para os sistemas">
        <Chevron dir="left" />
      </button>
      <button type="button" className="shoulder" onClick={() => onMove(-1)} aria-label="Sistema anterior">
        L1
      </button>
      <div className="sys-title">
        <h1>{shelf.name}</h1>
        <span className="dim">{shelf.games.length === shelf.all.length ? `${shelf.games.length} jogos` : `${shelf.games.length} de ${shelf.all.length}`}</span>
      </div>
      <button type="button" className="shoulder" onClick={() => onMove(1)} aria-label="Próximo sistema">
        R1
      </button>
      <span className="dim right">
        {[filter?.genre, filter?.decade && `anos ${filter.decade.slice(2)}`].filter(Boolean).join(" · ") || store.SORT_LABEL[prefs.sort]}
        {shelf.games.length > 0 && ` · jogo ${index + 1} de ${shelf.games.length}`}
        {shelfCount > 1 && ` · sistema ${shelfPos + 1} de ${shelfCount}`}
      </span>
    </header>
  );
  if (!g) {
    return (
      <div className="screen">
        <div className="shade shade-games" aria-hidden="true" />
        {header}
        <EmptySystem name={shelf.def?.name ?? shelf.name} dir={empty.dir} onRescan={empty.onRescan} onFolders={empty.onFolders} sound={empty.sound} />
        <footer className="hints">
          <Hint b="L1 R1">Sistema</Hint>
          <Hint b="A" round primary>
            Confirmar
          </Hint>
          <Hint b="B" round>
            Sistemas
          </Hint>
        </footer>
      </div>
    );
  }

  const def = systemById(g.system);
  const play = plays[g.path];
  const tags = tagsOf(g.stem);
  const bg = g.media.fanart ?? g.media.screenshot ?? g.media.titlescreen;
  const file = g.path.split("/").pop() ?? "";
  const ext = file.includes(".") ? file.split(".").pop()!.toUpperCase() : "";
  const soon = def?.launcher.kind === "soon";
  const meta = g.meta ?? undefined;
  const fav = favs.has(g.path);

  return (
    <div className="screen">
      <Backdrop path={bg} />
      <div className="shade shade-games" aria-hidden="true" />

      {header}

      {offline && (
        <div className="offline-bar" role="status">
          <span className="dot" />
          <span className="strong">{offline.wrongToken ? "O servidor recusou o token" : "Sem conexão com o servidor"}</span>
          <span className="dim">
            Dá para jogar o que está no aparelho.
            {offline.pending > 0 ? ` ${offline.pending === 1 ? "O save novo será enviado" : `Os ${offline.pending} saves novos serão enviados`} ${offline.wrongToken ? "com o token certo" : "quando a conexão voltar"}.` : ` Os saves novos sobem ${offline.wrongToken ? "com o token certo" : "quando a conexão voltar"}.`}
          </span>
          <span className="dim retry">{offline.wrongToken ? "Troque em Configurações, Servidor" : "Tentando de novo a cada 20 s"}</span>
        </div>
      )}

      <div className="games-body">
        <aside className="panel" aria-label="Jogo selecionado">
          <Snap game={g} withSound={prefs.videoSound} paused={paused} />

          <div className="title-block">
            <h2>{titleOf(g)}</h2>
            <span className="amber-line">
              {fav && (
                <span className="fav-mark">
                  <Star size={13} /> Favorito ·{" "}
                </span>
              )}
              {[def?.short, meta?.year, meta?.genre, ...(meta ? [] : tags)].filter(Boolean).join(" · ")}
            </span>
            {meta?.rating !== undefined && meta.rating > 0 && <Rating value={meta.rating} />}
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
              <span className={`v${soon ? " warn" : ""}`}>{def ? launcherLabel(launcherFor(def, prefs, g.path)) : "?"}</span>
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
              <span className="v">
                {ext || "?"} · {g.discs && g.discs.length > 1 ? `${g.discs.length} discos` : tags.length ? tags.join(", ") : "cartão SD"}
              </span>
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
            <button type="button" className="btn-detail" onClick={onDetails}>
              Detalhes
            </button>
            <button type="button" className={`btn-side${fav ? " on" : ""}`} onClick={onFav} aria-pressed={fav}>
              <span className="key round">X</span>
              <Star size={14} />
            </button>
          </div>
        </aside>

        <section className="grid-wrap" aria-label="Jogos">
          <div className="grid" ref={gridRef}>
            {shelf.games.map((x, i) => {
              const on = i === index;
              return (
                <button key={x.path} type="button" className={`tile${on ? " on" : ""}${hidden.has(x.path) ? " hidden-game" : ""}`} style={{ aspectRatio: String(ratio) }} onClick={() => onPick(i)} aria-label={titleOf(x)} aria-pressed={on}>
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
        <Hint b="SELECT">Opções</Hint>
        <Hint b="A" round primary>
          Jogar
        </Hint>
        <Hint b="Y" round>
          Detalhes
        </Hint>
        <Hint b="X" round>
          Favoritar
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const video = game.media.video;
  const still = game.media.cover ?? game.media.screenshot ?? game.media.titlescreen;

  useEffect(() => {
    setPlaying(false);
    if (!video || paused) return;
    const t = window.setTimeout(() => setPlaying(true), VIDEO_DELAY);
    return () => window.clearTimeout(t);
  }, [game.path, video, paused]);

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

/** Nota do ES-DE (0 a 1) em cinco estrelas, com meia estrela. */
function Rating({ value }: { value: number }) {
  const halves = Math.round(value * 10);
  return (
    <span className="rating" aria-label={`Nota ${(value * 5).toFixed(1)} de 5`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(2, halves - i * 2));
        return (
          <span key={i} className={`star s${fill}`}>
            <Star size={14} />
          </span>
        );
      })}
      <span className="dim">{(value * 5).toFixed(1)}</span>
    </span>
  );
}

/** Tempo de cada fanart na proteção de tela; vídeo troca quando acaba (ou depois de 30 s). */
const SAVER_STILL = 10000;
const SAVER_VIDEO_MAX = 30000;

/** Proteção de tela: vídeos e fanarts de jogos ao acaso, com o nome. Qualquer botão ou toque sai. */
function Screensaver({ library }: { library: api.SystemGames[] | null }) {
  const pool = useMemo(
    () => (library ?? []).flatMap((sg) => sg.games.filter((g) => g.media.video || g.media.fanart).map((g) => ({ ...g, system: sg.id }))),
    [library],
  );
  const pickOne = () => pool[Math.floor(Math.random() * pool.length)];
  const [g, setG] = useState(pickOne);
  const next = () => setG(pickOne());

  useEffect(() => {
    if (!g) return;
    const t = window.setTimeout(next, g.media.video ? SAVER_VIDEO_MAX : SAVER_STILL);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g]);

  if (!g) return <div className="saver" />;
  const def = systemById(g.system);
  return (
    <div className="saver">
      {g.media.video ? (
        <video key={g.path} src={api.fileUrl(g.media.video)} autoPlay muted playsInline onEnded={next} onError={next} />
      ) : (
        <Backdrop path={g.media.fanart} />
      )}
      <div className="saver-label">
        {g.media.marquee ? <img src={api.fileUrl(g.media.marquee)} alt="" /> : <span className="saver-title">{titleOf(g)}</span>}
        <span className="dim">{[def?.name, g.meta?.year].filter(Boolean).join(" · ")}</span>
      </div>
    </div>
  );
}
