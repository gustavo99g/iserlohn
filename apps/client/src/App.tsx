import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import { Debug } from "./Debug";
import { Extras, Viewer } from "./Extras";
import { Menu, MenuRow, cycle } from "./Menu";
import { Settings } from "./Settings";
import { Review, ReviewEntry } from "./Review";
import { warmThumb } from "./Thumb";
import { ALL, CollectionView, CollectionsHome, GamePicker, NameEditor, RECENT, StartMenu, collectionGames } from "./Collections";
import { Ended, Launching, Opening, SessionEnd } from "./Play";
import { Details } from "./Details";
import { Conflict, SaveHistory } from "./Sync";
import { CATALOG_SYSTEMS, CatalogPage, Explore, Hero, Owned, Search, Wishlist, buildShelves, ownedIndex, ownedOf } from "./Store";
import { EmptyLibrary, Splash } from "./States";
import { Setup } from "./Setup";
import { allBiosDirs, Launcher, Manifest, SYSTEMS, SystemDef, chosenOption, displayTitle, installedPackage, launcherLabel, launcherOf, optionsFor, systemById } from "./systems";
import { EmuMissing, EmuPicker, EmulatorsScreen } from "./Emulators";
import { Sound, playSound } from "./sound";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import { useCatalogs } from "./useCatalogs";
import { useCloud } from "./useCloud";
import { useLibrarySync } from "./useLibrarySync";
import { useScraper } from "./useScraper";
import { useWishlist } from "./useWishlist";
import { COLS, Entry, FAVS, Filter, Shelf, TILE_W, byTitle, decadeOf, emuOf, genreOf, letterOf, passes, titleOf, uniq, withSystem } from "./entries";
import { Games } from "./GamesScreen";
import { reuse } from "./reuse";
import { Screensaver } from "./Screensaver";
import { Systems } from "./SystemsScreen";
import { FolderForm, Message, Stage } from "./ui";
import "./App.css";
import "./Library.css";

/** Telas da loja abertas por cima do Explorar (a última é a da frente). */
type StoreView = { kind: "game"; game: api.CatalogGame; from: string } | { kind: "wishes" } | { kind: "search"; system?: string };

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
  const [reviewing, setReviewing] = useState(false);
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
  const { cloud, cloudOff, wrongToken, pending, refreshCloud } = useCloud(server, active);
  const [conflict, setConflict] = useState<null | { open: NonNullable<typeof opening>; report: api.SyncReport }>(null);
  const [history, setHistory] = useState<null | { title: string; game: api.GameRef }>(null);
  const libraryRef = useRef(library);
  libraryRef.current = library;
  /** Jogo com a arte trocada, para seguir quando a leitura nova chegar (ver `refreshGame`). */
  const follow = useRef<{ path: string; before: api.SystemGames[] | null } | null>(null);

  const plays = useLibrarySync({ library, online: !!server.url && !cloudOff && active, favs, collections, plays: ownPlays, onFavs: setFavs, onCollections: setCollections });

  useEffect(() => store.saveNav(nav), [nav]);
  useEffect(() => store.savePrefs(prefs), [prefs]);

  const toastTimer = useRef(0);
  const flash = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3500);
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
        const read = libs[0].map((sg) => ({ ...sg, games: [...sg.games, ...libs.slice(1).flatMap((l) => l.find((x) => x.id === sg.id)?.games ?? [])] }));
        // Quase sempre nada mudou desde a última leitura: aí a tela e o cache ficam como estão.
        const lib = reuse(libraryRef.current, read, follow.current?.path);
        const at = Date.now();
        setError("");
        setLibrary(lib);
        setLastScan(at);
        store.saveLibraryCache({ romsDir: folders.romsDir, mediaDir: folders.mediaDir, at, library: lib }, lib === libraryRef.current);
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

  // A ordem de A a Z só muda com a biblioteca. Favoritar, filtrar ou jogar não ordena tudo de novo.
  const sorted = useMemo(() => new Map((library ?? []).map((sg) => [sg.id, sg.games.map((g) => withSystem(g, sg.id)).sort(byTitle)])), [library]);
  /** O tempo de jogo só muda as prateleiras quando a ordem depende dele. */
  const orderPlays = prefs.sort === "az" ? null : plays;
  const shelves = useMemo<Shelf[]>(() => {
    if (!library) return [];
    // Recebe os jogos já de A a Z.
    const order = (az: Entry[]) => {
      if (!orderPlays) return az;
      const by = prefs.sort === "played" ? "totalMs" : "lastAt";
      return [...az].sort((a, b) => (orderPlays[b.path]?.[by] ?? 0) - (orderPlays[a.path]?.[by] ?? 0));
    };
    const list: Shelf[] = [];
    const favorites: Entry[] = [];
    const make = (id: string, name: string, subtitle: string, all: Entry[], def?: SystemDef): Shelf => {
      const ordered = order(all);
      return { id, name, subtitle, def, all: ordered, games: ordered.filter((g) => passes(g, filters[id])) };
    };
    for (const sg of library) {
      const def = systemById(sg.id);
      if (!def) continue;
      const games = (sorted.get(sg.id) ?? []).filter((g) => prefs.showHidden || !hidden.has(g.path));
      if (games.length === 0 && !prefs.showEmpty) continue;
      favorites.push(...games.filter((g) => favs.has(g.path)));
      list.push(make(def.id, def.name, `${def.maker} · ${def.year}`, games, def));
    }
    if (favorites.length) list.unshift(make(FAVS, "Favoritos", "Os jogos que você marcou", favorites.sort(byTitle)));
    return list;
  }, [library, sorted, orderPlays, favs, hidden, filters, prefs.sort, prefs.showHidden, prefs.showEmpty]);

  // Depois do scrape ou da troca de capa, o nome pode mudar e o jogo mudar de lugar na ordem:
  // segue o jogo pelo caminho para os Detalhes continuarem nele, já com o nome e as artes novas.
  useEffect(() => {
    // Só depois que a varredura nova chegar (a biblioteca mudou).
    if (!follow.current || !library || library === follow.current.before) return;
    const path = follow.current.path;
    follow.current = null;
    const i = shelves.find((s) => s.id === nav.system)?.games.findIndex((g) => g.path === path) ?? -1;
    if (i >= 0 && i !== nav.game) setNav((n) => ({ ...n, game: i }));
    const sg = library.find((x) => x.games.some((g) => g.path === path));
    const fresh = sg && withSystem(sg.games.find((g) => g.path === path)!, sg.id);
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

  const { scrape, reviewCount, setReviewCount, stopScrape, runScrape, scrapingOne, scrapeOne, findOne, coversOf, setCoverOf } = useScraper({ library, keys, scan, refreshGame, flash, sound });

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
    () => (library ?? []).flatMap((sg) => sg.games.map((g) => withSystem(g, sg.id))).filter((g) => systemById(g.system) && (prefs.showHidden || !hidden.has(g.path))),
    [library, hidden, prefs.showHidden],
  );
  const collId = coll?.id;
  const collOpen = useMemo(() => (collId ? collectionGames(collId, entries, plays, collections) : []), [collId, entries, plays, collections]);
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
  const { catalogs, catLoading, loadCatalog, catRefreshing, refreshCatalogs } = useCatalogs(keys, flash);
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

  const { wishes, wished, toggleWish } = useWishlist({ library, owned, server, cloudOff, active, flash });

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
    const byPath = new Map((library ?? []).flatMap((sg) => sg.games.map((g) => [g.path, withSystem(g, sg.id)] as const)));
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
    const byPath = new Map((library ?? []).flatMap((sg) => sg.games.map((g) => [g.path, withSystem(g, sg.id)] as const)));
    const list = Object.entries(items)
      .map(([path, it]) => ({ g: byPath.get(path), ...it }))
      .filter((x): x is ReviewEntry<Entry> => !!x.g)
      .sort((a, b) => byTitle(a.g, b.g));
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
            games={collOpen}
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
