// O que o app lembra entre uma abertura e outra: pastas, tempo de jogo e onde você parou.
// Fica no localStorage da WebView, que o Android mantém junto com os dados do app.

import { EMPTY } from "./libsync";
import type { Shared } from "./libsync";

export type PlayRecord = { system: string; totalMs: number; lastAt: number; sessions: number };

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const CACHE_KEY = "lib:cache";
const write = (key: string, value: unknown) => {
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(key, text);
  } catch {
    // Sem espaço: a leitura guardada da biblioteca é de longe a maior e se refaz sozinha. Ela sai
    // para o tempo de jogo, os favoritos e as coleções não deixarem de ser gravados.
    if (key === CACHE_KEY) return;
    try {
      localStorage.removeItem(CACHE_KEY);
      localStorage.setItem(key, text);
    } catch {
      // bloqueado: segue sem lembrar
    }
  }
};

export const DEFAULT_MEDIA = "/storage/emulated/0/ES-DE/downloaded_media";

/** `romsDir` é a pasta principal; `extraRoms`, as outras marcadas no primeiro uso. */
export type Folders = { romsDir: string; mediaDir: string; extraRoms?: string[] };
export const romsDirsOf = (f: Folders) => [f.romsDir, ...(f.extraRoms ?? [])].filter(Boolean);

/** O primeiro uso já foi feito (ou pulado por quem veio da 0.2). */
export const loadSetupDone = () => read<boolean>("lib:setup", false);
export const saveSetupDone = () => write("lib:setup", true);
export const loadFolders = () => read<Folders>("lib:folders", { romsDir: "", mediaDir: DEFAULT_MEDIA });
export const saveFolders = (f: Folders) => write("lib:folders", f);

/** Tempo de jogo e última vez, por caminho da ROM. */
export const loadPlays = () => read<Record<string, PlayRecord>>("lib:plays", {});
/** `durationMs` é o tempo com o console acordado, que pode ser menor que `endedAt - startedAt`. */
export function recordSession(path: string, system: string, durationMs: number, startedAt: number, endedAt: number) {
  const plays = loadPlays();
  const prev = plays[path] ?? { system, totalMs: 0, lastAt: 0, sessions: 0 };
  plays[path] = { system, totalMs: prev.totalMs + durationMs, lastAt: endedAt, sessions: prev.sessions + 1 };
  write("lib:plays", plays);
  const log = loadSessions();
  log.push({ game: path, system, startedAt, endedAt, playedMs: durationMs });
  write("lib:sessions", log.slice(-MAX_SESSIONS));
  return plays;
}

/** Cada sessão, para os números da semana (as mais antigas saem quando passa do limite). */
export type Session = { game: string; system: string; startedAt: number; endedAt: number; playedMs?: number };
export const sessionMs = (s: Session) => s.playedMs ?? s.endedAt - s.startedAt;
const MAX_SESSIONS = 2000;
export const loadSessions = () => read<Session[]>("lib:sessions", []);

/** Segunda-feira 0h da semana de `at`, no horário do aparelho. */
export const weekStart = (at = Date.now()) => {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};

/** O jogo que acabou de ser aberto, para saber de qual sistema era quando o emulador fechar. */
/** `path` é o arquivo aberto (o disco); `game` é o caminho do jogo, onde o tempo fica guardado. */
export type Running = { path: string; system: string; game?: string; emuId?: string; emuName?: string; names?: string[] };
export const setRunning = (path: string, system: string, game = path, emu?: { id: string; name: string; names: string[] }) =>
  write("lib:running", { path, system, game, emuId: emu?.id, emuName: emu?.name, names: emu?.names });
export const takeRunning = () => {
  const r = read<Running | null>("lib:running", null);
  write("lib:running", null);
  return r;
};

export type Nav = { screen: "systems" | "games"; system: string; game: number };
export const loadNav = () => read<Nav>("lib:nav", { screen: "systems", system: "", game: 0 });
export const saveNav = (n: Nav) => write("lib:nav", n);
/** Aba da tela inicial: Explorar (loja) ou Biblioteca. */
export type Tab = "explore" | "library";
export const loadTab = () => read<Tab>("lib:tab", "explore");
export const saveTab = (t: Tab) => write("lib:tab", t);

export const formatPlaytime = (ms: number) => {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(min % 60).padStart(2, "0")}`;
};

/** "47 min", "1 h 12 min": o formato longo das telas de sessão e de detalhes. */
export const formatDuration = (ms: number) => {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
};

/** "01:58" */
export const formatClock = (at: number) => new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export const formatWhen = (at: number) => {
  // Dias do calendário, não blocos de 24 h: às 8h, o que foi às 23h40 já é "ontem".
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(Date.now()) - midnight(at)) / 86400000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 30) return `há ${days} dias`;
  return new Date(at).toLocaleDateString("pt-BR");
};

/** Jogos marcados como favoritos (por caminho da ROM). */
export const loadFavs = () => new Set(read<string[]>("lib:favs", []));
export const saveFavs = (favs: Set<string>) => write("lib:favs", [...favs]);

/** Códigos de disco de cada jogo (pelo caminho), aprendidos pelos save states do fim da sessão. */
export const serialsOf = (game: string) => read<Record<string, string[]>>("lib:serials", {})[game] ?? [];
export const addSerials = (game: string, serials: string[]) => {
  if (!serials.length) return;
  const all = read<Record<string, string[]>>("lib:serials", {});
  all[game] = [...new Set([...(all[game] ?? []), ...serials])];
  write("lib:serials", all);
};

/** Jogos escondidos da lista (por caminho da ROM). Nada é apagado do cartão. */
export const loadHidden = () => new Set(read<string[]>("lib:hidden", []));
export const saveHidden = (h: Set<string>) => write("lib:hidden", [...h]);

export type Sort = "az" | "played" | "recent";
export const SORT_LABEL: Record<Sort, string> = { az: "A a Z", played: "Mais jogados", recent: "Jogados por último" };

export type Prefs = {
  sounds: boolean;
  haptics: boolean;
  videoSound: boolean;
  sort: Sort;
  /** Core do RetroArch escolhido por sistema, quando difere do padrão (até a 0.3; a 0.4 usa `emulators`). */
  cores: Record<string, string>;
  /** Emulador escolhido por sistema (`ra:<núcleo>` ou `app:<manifesto>`), na tela Emuladores. */
  emulators: Record<string, string>;
  /** Exceções por jogo (caminho da ROM -> emulador). */
  gameEmulators: Record<string, string>;
  /** Minutos parado até a proteção de tela (0 desliga). */
  screensaver: number;
  showHidden: boolean;
  /** Sistemas conhecidos sem nenhum jogo aparecem no carrossel (tela 17b). */
  showEmpty: boolean;
  /** Nome deste aparelho, escolhido no primeiro uso. */
  deviceName: string;
  /**
   * Fecha o emulador quando você volta para o Iserlohn depois do jogo. Desligado e fora das
   * Configurações: no Odin (01/12) o killBackgroundProcesses não fechou nenhum emulador.
   */
  closeEmulator: boolean;
  /** Envia os save states (os 2 mais novos de cada sessão) junto com os saves do jogo. */
  syncStates: boolean;
};
const DEFAULT_PREFS: Prefs = { sounds: true, haptics: true, videoSound: true, sort: "az", cores: {}, emulators: {}, gameEmulators: {}, screensaver: 3, showHidden: false, showEmpty: false, deviceName: "", closeEmulator: false, syncStates: true };
export const loadPrefs = (): Prefs => ({ ...DEFAULT_PREFS, ...read<Partial<Prefs>>("lib:prefs", {}) });
export const savePrefs = (p: Prefs) => write("lib:prefs", p);

/** A última leitura da biblioteca, para o app abrir sem esperar o cartão SD. */
export type LibraryCache<T> = { romsDir: string; mediaDir: string; at: number; library: T };
export const loadLibraryCache = <T,>() => {
  const c = read<LibraryCache<T> | null>(CACHE_KEY, null);
  return c && { ...c, at: Math.max(c.at, read("lib:scanned-at", 0)) };
};
/** `same`: nada mudou desde a última vez, então só a hora é gravada (o resto passa de 1 MB). */
export const saveLibraryCache = <T,>(c: LibraryCache<T>, same = false) => {
  write("lib:scanned-at", c.at);
  if (!same || localStorage.getItem(CACHE_KEY) === null) write(CACHE_KEY, c);
};

/** Credenciais do scraper. Ficam só neste aparelho, nunca no código. */
export type ScraperKeys = {
  steamgriddb: string;
  /** Chave da API web do RetroAchievements. */
  ra: string;
  /** Usuário do RetroAchievements (para o progresso nas conquistas). */
  raUser: string;
  /** Client ID e Client Secret da Twitch, para o IGDB. */
  igdb: { clientId: string; clientSecret: string };
};
/** Chave do SteamGridDB que o build do APK embute (segredo STEAMGRIDDB_KEY no GitHub); vale enquanto a pessoa não puser outra. */
export const BUILT_IN_SGDB: string = import.meta.env.VITE_STEAMGRIDDB_KEY ?? "";
/** Idem para o RetroAchievements (segredo RA_API_KEY) e o IGDB (IGDB_CLIENT_ID e IGDB_CLIENT_SECRET). */
export const BUILT_IN_RA: string = import.meta.env.VITE_RA_API_KEY ?? "";
export const BUILT_IN_RA_USER: string = import.meta.env.VITE_RA_USER ?? "";
export const BUILT_IN_IGDB = { clientId: import.meta.env.VITE_IGDB_CLIENT_ID ?? "", clientSecret: import.meta.env.VITE_IGDB_CLIENT_SECRET ?? "" };
export const loadScraperKeys = (): ScraperKeys => {
  // Chaves antigas do ScreenScraper (até a 0.4) podem estar guardadas aqui: são ignoradas.
  const k = read<Partial<ScraperKeys>>("lib:scraper-keys", {});
  const igdb = k.igdb?.clientId && k.igdb.clientSecret ? k.igdb : BUILT_IN_IGDB;
  return { steamgriddb: k.steamgriddb || BUILT_IN_SGDB, ra: k.ra || BUILT_IN_RA, raUser: k.raUser || BUILT_IN_RA_USER, igdb: { ...igdb } };
};
export const hasIgdb = (k: ScraperKeys) => !!(k.igdb.clientId && k.igdb.clientSecret);
/** Os campos de chave que vão em cada pedido ao scraper. */
export const scraperAuth = (k: ScraperKeys) => ({
  steamgriddbKey: k.steamgriddb,
  raKey: k.ra,
  igdb: hasIgdb(k) ? k.igdb : null,
});
export const saveScraperKeys = (k: ScraperKeys) => write("lib:scraper-keys", k);
/** Quais fontes estavam ligadas: jogo que nada achou só é tentado de novo quando isso muda. */
export const scraperSignature = (k: ScraperKeys) => ["libretro", k.steamgriddb && "sgdb", k.ra && "ra", hasIgdb(k) && "igdb"].filter(Boolean).join("+");

/** Jogos (caminho da ROM) em que o scraper não achou tudo, com as fontes usadas na tentativa. */
export const loadScrapeMissed = () => read<Record<string, string>>("lib:scrape-missed", {});
export const saveScrapeMissed = (m: Record<string, string>) => write("lib:scrape-missed", m);

/** Jogos para conferir depois do "Baixar as artes que faltam": sem capa, ou com arte de uma busca que trouxe outro nome. */
export type ReviewItem = { why: "missed" | "unsure"; note: string; at: number };
export const loadScrapeReview = () => read<Record<string, ReviewItem>>("lib:scrape-review", {});
export const saveScrapeReview = (r: Record<string, ReviewItem>) => write("lib:scrape-review", r);

/** Coleções criadas por você (caminhos das ROMs). Com servidor, iguais em todos os aparelhos (libsync.ts). */
export type Collection = { id: string; name: string; games: string[]; createdAt: number };
export const loadCollections = () => read<Collection[]>("lib:collections", []);
export const saveCollections = (c: Collection[]) => write("lib:collections", c);

/** O que o aparelho já combinou com o servidor sobre favoritos, coleções e tempo de jogo. */
export const loadShared = () => read<Shared>("lib:shared", EMPTY);
export const saveShared = (s: Shared) => write("lib:shared", s);
/** Id deste aparelho no servidor, criado na primeira vez. O nome não serve: dois podem ter o mesmo. */
export const deviceId = () => {
  let id = read("lib:device-id", "");
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    write("lib:device-id", id);
  }
  return id;
};

/** Servidor de saves (0.5): endereço e token. Vazio, o app funciona só com o que está no aparelho. */
export type Server = { url: string; token: string };
export const loadServer = () => read<Server>("lib:server", { url: "", token: "" });
export const saveServer = (s: Server) => write("lib:server", { url: s.url.trim().replace(/\/+$/, ""), token: s.token.trim() });
/** O que vai em cada pedido de sync, ou null sem servidor configurado. */
export const syncCfg = (prefs: Prefs) => {
  const s = loadServer();
  return s.url ? { server: s.url, token: s.token, device: prefs.deviceName || "Este aparelho" } : null;
};

/** Saves que ficaram sem enviar porque o servidor não respondeu no fim da sessão (sobem quando ele voltar). */
export type PendingSync = { game: import("./api").GameRef; since: number };
export const loadPending = () => read<PendingSync[]>("lib:sync-pending", []);
export const addPending = (p: PendingSync) => write("lib:sync-pending", [...loadPending().filter((x) => x.game.romPath !== p.game.romPath), p]);
export const removePending = (romPath: string) => write("lib:sync-pending", loadPending().filter((x) => x.game.romPath !== romPath));

/** Lista de desejos da loja: os jogos do catálogo, com a data em que entraram. Fica aqui e no servidor. */
export type Wish = { game: import("./api").CatalogGame; addedAt: number };
export const loadWishlist = () => read<Wish[]>("lib:wishlist", []);
export const saveWishlist = (w: Wish[]) => write("lib:wishlist", w);
/** Mudanças feitas sem servidor, para mandar quando ele responder (id -> pôs ou tirou). */
export const loadWishOps = () => read<Record<string, "add" | "remove">>("lib:wishlist-ops", {});
export const saveWishOps = (o: Record<string, "add" | "remove">) => write("lib:wishlist-ops", o);
/** Desejos que já estavam prontos pra jogar no último aviso (para avisar só dos novos). */
export const loadWishReady = () => read<string[]>("lib:wishlist-ready", []);
export const saveWishReady = (ids: string[]) => write("lib:wishlist-ready", ids);
