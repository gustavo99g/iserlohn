// Tipos e chamadas para o Rust. Os nomes batem com os structs do Rust (camelCase via serde).
import type { Item } from "./libsync";
import { invoke, addPluginListener, PluginListener, convertFileSrc } from "@tauri-apps/api/core";

export type FoundSave = { path: string; size: number; modified_ms: number; sha1: string };
export type SaveVersion = {
  game_id: string;
  hash: string;
  parent_hash: string | null;
  size: number;
  device: string;
  emulator: string;
  created_at: string;
  kind?: "save" | "state";
  slot?: string;
  file_name?: string;
  play_ms?: number | null;
  /** `session`, `offline`, `conflict` ou `restore`. */
  reason?: string;
  title?: string;
};
export type UploadOutcome =
  | { status: "uploaded"; save: SaveVersion }
  | { status: "conflict"; current: SaveVersion };
export type Emulator = { packageName: string; name: string; version: string };
export type GameExited = { romPath: string; startedAt: number; endedAt: number; durationMs: number };
export type GamepadKey = { keyCode: number; name: string; action: "down" | "up" };

// Comandos do app (apps/client/src-tauri/src/commands.rs)
export const pingServer = (server: string, token: string) =>
  invoke<string>("ping_server", { server, token });
export const findSaves = (romPath: string, extraDirs: string[] = []) =>
  invoke<FoundSave[]>("find_saves", { romPath, extraDirs });
/** `labels`: nome para mostrar de alguns itens (save do PPSSPP, slot do state), por caminho. */
export type GameSaves = { saves: FoundSave[]; states: FoundSave[]; labels?: Record<string, string>; serials?: string[] };
/**
 * Saves e save states do jogo, do mais novo para o mais antigo, nas pastas do emulador que abre ele
 * (`emulator`, id do manifesto: `retroarch`, `duckstation`, `ppsspp`...). `names` acha os cartões e
 * saves pelo título. Os states do DuckStation e do PCSX2 usam o código do disco: entram os de
 * `serials`, os do código lido dos discos (`discs`, além da ROM) e os que mudaram desde `sinceMs`;
 * os códigos achados pelo horário voltam em `serials`.
 */
export const gameSaves = (romPath: string, emulator?: string, names?: string[], serials?: string[], sinceMs?: number, discs?: string[]) =>
  invoke<GameSaves>("game_saves", { romPath, emulator, names, serials, sinceMs: sinceMs === undefined ? undefined : Math.max(0, Math.floor(sinceMs)), discs });
export const uploadSave = (args: {
  server: string;
  token: string;
  gameId: string;
  savePath: string;
  baseHash: string | null;
  device: string;
  emulator: string;
}) => invoke<UploadOutcome>("upload_save", args);
export const launchDesktop = (retroarch: string, corePath: string, romPath: string) =>
  invoke<{ durationMs: number; exitCode: number | null }>("launch_desktop", {
    retroarch,
    corePath,
    romPath,
  });

// Comandos do plugin (plugins/android). O prefixo é "plugin:<nome>|".
export const launchRetroArch = (packageName: string, romPath: string, core: string, closeOnExit = false) =>
  invoke<{ startedAt: number }>("plugin:iserlohn|launch_retroarch", {
    payload: { packageName, romPath, core, closeOnExit },
  });
export type Volume = {
  uuid: string;
  description: string;
  path: string;
  removable: boolean;
  primary: boolean;
  state: string;
};
export type DirEntry = { name: string; isDir: boolean; size: number };
export type SystemFolder = { system: string; path: string; count: number; sample: string[] };

export type Media = {
  cover?: string;
  fanart?: string;
  screenshot?: string;
  marquee?: string;
  titlescreen?: string;
  video?: string;
  extras: Extra[];
};
export type Extra = { path: string; kind: "image" | "pdf"; label: string };
export type Meta = {
  name?: string;
  desc?: string;
  year?: string;
  genre?: string;
  developer?: string;
  publisher?: string;
  players?: string;
  rating?: number;
};
/** `discs`: jogo de vários discos sem `.m3u` (o primeiro é `path`). */
export type Game = { path: string; stem: string; media: Media; meta?: Meta | null; discs?: string[] };
export type SystemGames = { id: string; games: Game[] };
export const scanLibrary = (romsDir: string, mediaDir: string, systems: { id: string; extensions: string[] }[]) =>
  invoke<SystemGames[]>("scan_library", { romsDir, mediaDir, systems });

/** Miniatura em cache de uma imagem do aparelho, com o tamanho da original. */
export type Thumb = { path: string; width: number; height: number };
/** `blur`: miniatura já desfocada, para fundo de imagem pequena. */
export const thumbnail = (path: string, width: number, blur = false) => invoke<Thumb>("thumbnail", { path, width, blur });

/** Caminho no aparelho -> URL que a WebView consegue mostrar (protocolo asset do Tauri). */
// Arquivo trocado no mesmo caminho (capa nova com o mesmo nome): a WebView mostraria a antiga do cache.
const changed: Record<string, number> = {};
export const fileChanged = (path: string) => {
  changed[path] = Date.now();
};
/** Muda quando o arquivo é trocado: quem guarda algo pelo caminho junta isto na chave. */
export const fileVersion = (path: string) => changed[path] ?? 0;
export const fileUrl = (path?: string) => (path ? convertFileSrc(path) + (changed[path] ? `?v=${changed[path]}` : "") : undefined);

export type ScrapeRequest = {
  system: string;
  stem: string;
  romPath: string;
  title: string;
  /** `meta` pede também o nome oficial (RetroAchievements e IGDB), descrição, ano e gênero (IGDB). */
  want: ("cover" | "screenshot" | "titlescreen" | "fanart" | "marquee" | "meta")[];
  steamgriddbKey?: string;
  /** Fonte escolhida na busca de um jogo; vazio tenta todas, na ordem. */
  source?: ScrapeSource;
  /** Nome digitado na busca; vazio usa o nome do arquivo. */
  query?: string;
  raKey?: string;
  igdb?: { clientId: string; clientSecret: string } | null;
  /** Resultado escolhido na lista da busca. */
  pick?: Candidate | null;
};
export type Candidate = { source: "retroachievements" | "igdb" | "steamgriddb"; id: string; name: string; year?: string | null; platform?: string | null; thumb?: string | null; medias: [string, string][]; meta?: Meta | null };
export type SearchResult = { candidates: Candidate[]; errors: string[] };
/** Busca o jogo por nome e devolve os resultados para a pessoa escolher. */
export const scrapeSearch = (req: ScrapeRequest) => invoke<SearchResult>("scrape_search", { req });
export type ScrapeSource = "" | "retroachievements" | "libretro" | "igdb" | "steamgriddb";
/** `unsure`: buscas por nome que trouxeram um jogo com outro nome ("IGDB: Chrono Cross"). */
export type ScrapeResult = { got: string[]; missed: string[]; errors: string[]; unsure: string[] };
/** Baixa as artes que faltam de um jogo para a memória do app (RetroAchievements, libretro, IGDB e SteamGridDB). */
export const scrapeGame = (req: ScrapeRequest) => invoke<ScrapeResult>("scrape_game", { req });
/** Uma capa que alguma fonte tem para o jogo (tela Capas). */
/** `name`: o nome do jogo nessa fonte; ao escolher a capa, vira o nome do jogo no app. */
export type CoverOption = { source: string; label: string; name?: string | null; url: string; thumb?: string | null };
export type CoverOptions = { options: CoverOption[]; errors: string[] };
export const coverOptions = (req: ScrapeRequest) => invoke<CoverOptions>("cover_options", { req });
/** Baixa a capa escolhida e troca a do jogo; devolve o caminho do arquivo. */
export const setCover = (system: string, stem: string, url: string, name?: string | null) =>
  invoke<string>("set_cover", { system, stem, url, name: name ?? null }).then((path) => {
    fileChanged(path);
    return path;
  });
/** Apaga as artes baixadas pelo scraper (as do ES-DE ficam). */
export const clearScraped = () => invoke<void>("clear_scraped");

export type Cheevo = { id: number; title: string; description: string; points: number; badge: string; earnedAt?: string | null; hardcore: boolean; order: number };
export type Cheevos = {
  gameId: number;
  title: string;
  user: string;
  total: number;
  earned: number;
  earnedHardcore: number;
  points: number;
  pointsEarned: number;
  list: Cheevo[];
  /** Última leitura guardada (sem rede). */
  offline: boolean;
};
/** Conquistas do RetroAchievements do jogo, com o progresso do usuário; `null` se o jogo não está lá.
 * `name` pode ter mais de um nome, um por linha (o do arquivo e o oficial). */
export const raProgress = (key: string, user: string, system: string, romPath: string, name: string) =>
  invoke<Cheevos | null>("ra_progress", { key, user, system, romPath, name });
/** "2026-10-14 21:10:00" (UTC, como o RetroAchievements manda) -> ms. */
export const raDate = (s: string) => Date.parse(s.replace(" ", "T") + "Z");

/** Arquivos (nome e tamanho) nas pastas de BIOS e uma subpasta abaixo. */
export type BiosDir = { dir: string; readable: boolean; files: { name: string; size: number }[] };
export const findBios = (dirs: string[]) => invoke<BiosDir[]>("find_bios", { dirs });
export const listDir = (path: string) => invoke<DirEntry[]>("list_dir", { path });
export const scanRoms = (root: string) => invoke<SystemFolder[]>("scan_roms", { root });

export const listVolumes = () =>
  invoke<{ volumes: Volume[] }>("plugin:iserlohn|list_volumes").then((r) => r.volumes);
export const launchIntent = (req: {
  packageName: string;
  activity?: string;
  action?: string;
  data?: string;
  extras?: Record<string, string>;
  category?: string;
  romPath?: string;
  /** Fecha o emulador quando o Iserlohn volta para a frente. */
  closeOnExit?: boolean;
}) => invoke<{ startedAt: number }>("plugin:iserlohn|launch_intent", { payload: req });
/** Abre um endereço no navegador ou na loja (página para instalar um emulador). */
export const openUrl = (url: string) => launchIntent({ packageName: "", data: url });

export const listEmulators = () =>
  invoke<{ emulators: Emulator[] }>("plugin:iserlohn|list_emulators").then((r) => r.emulators);
export const listInstalledApps = () =>
  invoke<{ emulators: Emulator[] }>("plugin:iserlohn|list_installed_apps").then((r) => r.emulators);
export const storageAccess = (request: boolean) =>
  invoke<{ granted: boolean }>("plugin:iserlohn|storage_access", { payload: { request } }).then(
    (r) => r.granted,
  );

export const hapticTick = () =>
  invoke<{ vibrated: boolean }>("plugin:iserlohn|haptic_tick").then((r) => r.vibrated);

// Eventos que o Kotlin dispara com trigger(...)
/** O app saiu da frente (tela bloqueada, emulador aberto) ou voltou. */
export const onAppState = (cb: (e: { active: boolean }) => void): Promise<PluginListener> =>
  addPluginListener("iserlohn", "appState", cb);
export const onGameExited = (cb: (e: GameExited) => void): Promise<PluginListener> =>
  addPluginListener("iserlohn", "gameExited", cb);
export const onGamepadKey = (cb: (e: GamepadKey) => void): Promise<PluginListener> =>
  addPluginListener("iserlohn", "gamepadKey", cb);

export const isAndroid = /android/i.test(navigator.userAgent);

// Sync de saves com o servidor (apps/client/src-tauri/src/sync.rs)
export type SyncCfg = { server: string; token: string; device: string };
export type GameRef = {
  romPath: string;
  system: string;
  title: string;
  emulator: string;
  names?: string[];
  serials?: string[];
  discs?: string[];
  playMs?: number;
  /** Núcleo do RetroArch que abre o jogo, para achar a pasta de saves dele. */
  core?: string;
  /** Sincroniza os save states também. */
  states?: boolean;
};
export type LocalSide = { path: string; modifiedMs: number; size: number; hash: string };
export type SyncReport = {
  offline: boolean;
  /** `up_to_date`, `download`, `upload`, `conflict`, `none` ou `unsupported`. */
  save: string;
  remote: SaveVersion | null;
  local: LocalSide | null;
  statesUp: string[];
  statesDown: string[];
  notes: string[];
};
export type History = { offline: boolean; key: string | null; versions: SaveVersion[]; states: SaveVersion[]; base: string | null; local: LocalSide | null };
export const syncBefore = (cfg: SyncCfg, game: GameRef) => invoke<SyncReport>("sync_before", { cfg, game });
export const syncAfter = (cfg: SyncCfg, game: GameRef, sinceMs: number) =>
  invoke<SyncReport>("sync_after", { cfg, game, sinceMs: Math.max(0, Math.floor(sinceMs)) });
/** Tela 8: `keep` é "local" (o deste aparelho) ou "server". */
export const syncResolve = (cfg: SyncCfg, game: GameRef, keep: "local" | "server") => invoke<SyncReport>("sync_resolve", { cfg, game, keep });
export const saveHistory = (cfg: SyncCfg, game: GameRef) => invoke<History>("save_history", { cfg, game });
export const restoreVersion = (cfg: SyncCfg, game: GameRef, hash: string) => invoke<SyncReport>("restore_version", { cfg, game, hash });
/** null quando o servidor não respondeu. */
export const syncOverview = (cfg: SyncCfg) => invoke<SaveVersion[] | null>("sync_overview", { cfg });
/** Os ids de vários jogos de uma vez, de pares sistema e caminho. */
export const gameKeys = (games: [string, string][]) => invoke<string[]>("game_keys", { games });
/** Favoritos, coleções e tempo de jogo. null quando o servidor não respondeu ou é de uma versão sem isso. */
export const librarySync = (cfg: SyncCfg, items: Item[]) => invoke<Item[] | null>("library_sync", { cfg, items });
/** null quando o servidor não respondeu ou é de uma versão sem isso. */
export const backupStatus = (cfg: SyncCfg) => invoke<{ ok_ms: number | null; failed_ms: number | null } | null>("backup_status", { cfg });
/** O servidor respondeu, mas recusou o token (`WRONG_TOKEN` no sync.rs). */
export const isWrongToken = (e: unknown) => String(e).includes("token errado");
export const gameKey = (system: string, romPath: string) => invoke<string>("game_key", { system, romPath });

// Loja (Explorar): catálogo de cada plataforma (apps/client/src-tauri/src/catalog.rs)
export type CatalogGame = {
  id: string;
  system: string;
  title: string;
  year: number | null;
  genres: string[];
  developer: string | null;
  publisher: string | null;
  players: string | null;
  /** 0 a 100 (IGDB). */
  rating: number | null;
  ratingCount: number;
  summary: string | null;
  cover: string | null;
  screenshot: string | null;
  art: string | null;
  regions: string[];
  names: string[];
  key: string;
  /** Id no IGDB: o mesmo jogo em outra plataforma tem o mesmo. */
  igdbId?: number | null;
  /** Quando saiu nesta plataforma (ms). */
  releasedMs?: number | null;
};
export type Catalog = { system: string; builtAtMs: number; source: "igdb" | "dat"; games: CatalogGame[]; notes: string[] };
export type IgdbLogin = { clientId: string; clientSecret: string };
export const catalog = (system: string, igdb: IgdbLogin | null, refresh = false) => invoke<Catalog>("catalog", { system, igdb, refresh });
export type ServerWish = { id: string; item: CatalogGame; device: string; added_at?: string };
/** null quando o servidor não respondeu. */
export const wishlistGet = (cfg: SyncCfg) => invoke<ServerWish[] | null>("wishlist_get", { cfg });
/** `item` null tira da lista. Volta false quando o servidor não respondeu. */
export const wishlistSet = (cfg: SyncCfg, id: string, item: CatalogGame | null) => invoke<boolean>("wishlist_set", { cfg, id, item });
