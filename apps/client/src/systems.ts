import type { BiosDir } from "./api";
// Sistemas que o Iserlohn conhece. O `id` é o nome da pasta no padrão do ES-DE.
// Para trocar um core, mude aqui (o nome é o do arquivo `<core>_libretro_android.so`).
// Os emuladores vêm dos manifestos em manifests/emulators (um JSON por emulador).

/** Um emulador, como está em manifests/emulators/<id>.json. */
export type Manifest = {
  id: string;
  name: string;
  /** Do preferido para o alternativo; vale o primeiro instalado. */
  packages: string[];
  systems: string[];
  recommended?: string[];
  launch: { kind?: "retroarch"; activity?: string; action?: string; category?: string; data?: string; extras?: Record<string, string> };
  install?: string;
  note?: string;
  /** Pastas onde o emulador procura a BIOS, a partir da memória interna (`RetroArch/system`). */
  bios?: string[];
  /** Sistemas em que ele roda sem BIOS (HLE), mesmo o sistema pedindo uma. */
  noBios?: string[];
  status: "validado" | "a conferir";
};

const files = import.meta.glob("../../../manifests/emulators/*.json", { eager: true, import: "default" }) as Record<string, Manifest>;
export const MANIFESTS: Manifest[] = Object.values(files).sort((a, b) => a.name.localeCompare(b.name));
export const manifestById = (id: string) => MANIFESTS.find((m) => m.id === id);

/** Como o sistema abre por padrão: RetroArch com um núcleo, um app (manifesto) ou ainda não abre. */
export type DefaultLauncher = { kind: "retroarch"; core: string } | { kind: "app"; id: string } | { kind: "soon"; emulator: string };

/** O emulador já resolvido para um jogo. `option` é o id guardado nas escolhas (`ra:snes9x`, `app:ppsspp`). */
export type Launcher =
  | { kind: "retroarch"; core: string; app: Manifest; option: string }
  | { kind: "app"; app: Manifest; option: string }
  | { kind: "soon"; emulator: string; option: string };

export type SystemDef = {
  id: string;
  name: string;
  /** Nome curto, para os cartões menores do carrossel. */
  short: string;
  desc: string;
  /** Tem foto em public/consoles/<id>.webp (créditos em CREDITS.md). */
  art?: boolean;
  maker: string;
  year: number;
  extensions: string[];
  launcher: DefaultLauncher;
  /** Proporção da capa (largura / altura), para a grade respeitar o formato de cada console. */
  coverRatio: number;
};

export const SYSTEMS: SystemDef[] = [
  { id: "gb", short: "GB", desc: "O primeiro portátil da Nintendo. Tela verde, pilhas que duravam semanas e clássicos como Tetris, Link's Awakening e Pokémon.", art: true, name: "Game Boy", maker: "Nintendo", year: 1989, extensions: ["gb", "zip", "7z"], launcher: { kind: "retroarch", core: "gambatte" }, coverRatio: 1 },
  { id: "snes", short: "SNES", desc: "O console 16 bits da Nintendo. Ficou marcado pelos RPGs da Square e por plataformas como Super Mario World e Donkey Kong Country.", art: true, name: "Super Nintendo", maker: "Nintendo", year: 1990, extensions: ["sfc", "smc", "zip", "7z"], launcher: { kind: "retroarch", core: "snes9x" }, coverRatio: 1.38 },
  { id: "segacd", short: "Sega CD", desc: "O acessório de CD do Mega Drive. Trouxe vídeo e áudio de CD, com jogos como Snatcher, Lunar e Sonic CD.", art: true, name: "Sega CD", maker: "Sega", year: 1991, extensions: ["cue", "chd", "m3u", "iso"], launcher: { kind: "retroarch", core: "genesis_plus_gx" }, coverRatio: 0.88 },
  { id: "saturn", short: "Saturn", desc: "O console 32 bits da Sega. Forte em jogos de luta e de arcade, e com RPGs que só saíram no Japão.", art: true, name: "Saturn", maker: "Sega", year: 1994, extensions: ["m3u", "chd", "cue", "ccd", "iso"], launcher: { kind: "retroarch", core: "mednafen_saturn" }, coverRatio: 0.88 },
  { id: "psx", short: "PS1", desc: "A estreia da Sony nos videogames. Popularizou os jogos em CD e os gráficos 3D, com séries como Final Fantasy, Metal Gear e Resident Evil.", art: true, name: "PlayStation", maker: "Sony", year: 1994, extensions: ["m3u", "chd", "cue", "pbp", "iso", "ecm"], launcher: { kind: "app", id: "duckstation" }, coverRatio: 1 },
  { id: "wonderswancolor", short: "WSC", desc: "O portátil da Bandai, criado por Gunpei Yokoi. Recebeu versões de Final Fantasy e SaGa que ficaram no Japão.", art: true, name: "WonderSwan Color", maker: "Bandai", year: 2000, extensions: ["wsc", "ws", "zip", "7z"], launcher: { kind: "retroarch", core: "mednafen_wswan" }, coverRatio: 0.72 },
  { id: "dreamcast", short: "Dreamcast", desc: "O último console da Sega. Foi o primeiro com modem embutido e teve Shenmue, Jet Set Radio e Skies of Arcadia.", art: true, name: "Dreamcast", maker: "Sega", year: 1998, extensions: ["m3u", "chd", "gdi", "cdi", "cue"], launcher: { kind: "retroarch", core: "flycast" }, coverRatio: 1 },
  { id: "gba", short: "GBA", desc: "O portátil 32 bits da Nintendo. Recebeu versões de muitos clássicos do SNES e séries próprias como Golden Sun e Advance Wars.", art: true, name: "Game Boy Advance", maker: "Nintendo", year: 2001, extensions: ["gba", "zip", "7z"], launcher: { kind: "retroarch", core: "mgba" }, coverRatio: 1 },
  { id: "ps2", short: "PS2", desc: "Um dos consoles mais vendidos da história. Lia DVDs e teve uma biblioteca enorme, de Ōkami a Shadow of the Colossus.", art: true, name: "PlayStation 2", maker: "Sony", year: 2000, extensions: ["iso", "chd", "cso", "gz"], launcher: { kind: "app", id: "armsx2" }, coverRatio: 0.7 },
  { id: "gc", short: "GameCube", desc: "O console de mesa da Nintendo que usava mini discos. Teve Metroid Prime, The Wind Waker e versões caprichadas como Skies of Arcadia.", art: true, name: "GameCube", maker: "Nintendo", year: 2001, extensions: ["iso", "rvz", "gcz", "ciso"], launcher: { kind: "app", id: "dolphin" }, coverRatio: 0.7 },
  { id: "psp", short: "PSP", desc: "O portátil da Sony. Levou para o bolso jogos com cara de console de mesa, como Crisis Core e Monster Hunter.", art: true, name: "PSP", maker: "Sony", year: 2004, extensions: ["iso", "cso", "pbp", "chd"], launcher: { kind: "app", id: "ppsspp" }, coverRatio: 0.58 },
  { id: "wii", short: "Wii", desc: "O console da Nintendo com controle de movimento. Teve Super Mario Galaxy, Xenoblade Chronicles e The Last Story.", art: true, name: "Wii", maker: "Nintendo", year: 2006, extensions: ["iso", "rvz", "wbfs", "wad"], launcher: { kind: "app", id: "dolphin" }, coverRatio: 0.7 },
  { id: "switch", short: "Switch", desc: "O híbrido da Nintendo, que funciona na TV e na mão. Aqui ficam os jogos que você abre pelo Eden.", art: true, name: "Switch", maker: "Nintendo", year: 2017, extensions: ["nsp", "xci"], launcher: { kind: "app", id: "eden" }, coverRatio: 0.62 },
  { id: "n3ds", short: "3DS", desc: "O portátil de duas telas da Nintendo, com o 3D sem óculos. Teve Fire Emblem Awakening, Bravely Default e os Zelda remasterizados.", name: "Nintendo 3DS", maker: "Nintendo", year: 2011, extensions: ["3ds", "cci", "cxi", "cia", "3dsx", "app"], launcher: { kind: "app", id: "azahar" }, coverRatio: 0.9 },
];

export const systemById = (id: string) => SYSTEMS.find((s) => s.id === id);

/** Cores do RetroArch que fazem sentido em cada sistema (o primeiro é o padrão). */
export const CORE_OPTIONS: Record<string, string[]> = {
  gb: ["gambatte", "sameboy", "mgba", "gearboy"],
  snes: ["snes9x", "bsnes", "bsnes_mercury_balanced", "snes9x2010"],
  segacd: ["genesis_plus_gx", "picodrive"],
  saturn: ["mednafen_saturn", "yabasanshiro", "kronos", "yabause"],
  wonderswancolor: ["mednafen_wswan"],
  dreamcast: ["flycast"],
  gba: ["mgba", "gpsp", "vba_next", "vbam"],
  // Sistemas com app próprio: o RetroArch fica como alternativa.
  psx: ["swanstation", "pcsx_rearmed", "mednafen_psx_hw"],
  psp: ["ppsspp"],
  gc: ["dolphin"],
  wii: ["dolphin"],
};

/** Nome de cada core como o RetroArch mostra. */
const CORE_NAMES: Record<string, string> = {
  snes9x: "Snes9x",
  snes9x2010: "Snes9x 2010",
  bsnes: "bsnes",
  bsnes_mercury_balanced: "bsnes-mercury Balanced",
  gambatte: "Gambatte",
  sameboy: "SameBoy",
  gearboy: "Gearboy",
  mgba: "mGBA",
  gpsp: "gpSP",
  vba_next: "VBA Next",
  vbam: "VBA-M",
  genesis_plus_gx: "Genesis Plus GX",
  picodrive: "PicoDrive",
  mednafen_saturn: "Beetle Saturn",
  yabasanshiro: "YabaSanshiro",
  kronos: "Kronos",
  yabause: "Yabause",
  mednafen_wswan: "Beetle WonderSwan",
  flycast: "Flycast",
  swanstation: "SwanStation",
  pcsx_rearmed: "PCSX ReARMed",
  mednafen_psx_hw: "Beetle PSX HW",
  ppsspp: "PPSSPP",
  dolphin: "Dolphin",
};
export const coreName = (core: string) => CORE_NAMES[core] ?? core;

/** Escolhas de emulador guardadas: por sistema, por jogo (exceção) e os núcleos antigos (0.2/0.3). */
export type EmuPrefs = { cores: Record<string, string>; emulators?: Record<string, string>; gameEmulators?: Record<string, string> };

/** Uma opção de emulador para o sistema, na ordem: recomendado primeiro. */
export type EmuOption = { id: string; name: string; note: string; app: Manifest; core?: string; recommended: boolean };

const RA = () => manifestById("retroarch")!;

/** Os emuladores que abrem o sistema: apps dos manifestos e núcleos do RetroArch. */
export function optionsFor(def: SystemDef): EmuOption[] {
  const out: EmuOption[] = [];
  const dflt = defaultOption(def);
  for (const m of MANIFESTS) {
    if (m.launch.kind === "retroarch" || !m.systems.includes(def.id)) continue;
    out.push({ id: `app:${m.id}`, name: m.name, note: m.note ?? "", app: m, recommended: `app:${m.id}` === dflt });
  }
  const cores = CORE_OPTIONS[def.id] ?? (def.launcher.kind === "retroarch" ? [def.launcher.core] : []);
  cores.forEach((core, i) => {
    const id = `ra:${core}`;
    out.push({
      id,
      name: `RetroArch · ${coreName(core)}`,
      note: i === 0 && def.launcher.kind === "retroarch" ? "Núcleo padrão" : "",
      app: RA(),
      core,
      recommended: id === dflt,
    });
  });
  return out.sort((a, b) => Number(b.recommended) - Number(a.recommended));
}

function defaultOption(def: SystemDef) {
  const l = def.launcher;
  return l.kind === "retroarch" ? `ra:${l.core}` : l.kind === "app" ? `app:${l.id}` : "";
}

/** Qual opção vale para o jogo: exceção do jogo, escolha do sistema, núcleo antigo ou o padrão. */
export function chosenOption(def: SystemDef, prefs: EmuPrefs, rom?: string): { id: string; explicit: boolean; perGame: boolean } {
  const game = rom ? prefs.gameEmulators?.[rom] : undefined;
  if (game) return { id: game, explicit: true, perGame: true };
  const sys = prefs.emulators?.[def.id] ?? (prefs.cores[def.id] ? `ra:${prefs.cores[def.id]}` : undefined);
  if (sys) return { id: sys, explicit: true, perGame: false };
  return { id: defaultOption(def), explicit: false, perGame: false };
}

/** O emulador do jogo, já com o núcleo ou o app escolhido. */
export function launcherFor(def: SystemDef, prefs: EmuPrefs, rom?: string): Launcher {
  return launcherOf(def, chosenOption(def, prefs, rom).id);
}

export function launcherOf(def: SystemDef, option: string): Launcher {
  if (option.startsWith("ra:")) return { kind: "retroarch", core: option.slice(3), app: RA(), option };
  const m = option.startsWith("app:") ? manifestById(option.slice(4)) : undefined;
  if (m) return { kind: "app", app: m, option };
  const l = def.launcher;
  return l.kind === "soon" ? { kind: "soon", emulator: l.emulator, option: "" } : launcherOf(def, defaultOption(def));
}

export const launcherLabel = (l: Launcher) =>
  l.kind === "retroarch" ? `RetroArch · ${coreName(l.core)}` : l.kind === "app" ? l.app.name : `${l.emulator} (em breve)`;

/** O pacote instalado do emulador (o primeiro da lista do manifesto que estiver no aparelho). */
export const installedPackage = (m: Manifest, installed: Set<string> | null) =>
  installed ? m.packages.find((p) => installed.has(p)) : m.packages[0];

/** BIOS de cada sistema: algum destes arquivos (nome em minúsculas) ou um teste pelo nome e tamanho. */
export const BIOS: Record<string, { files?: string[]; test?: (name: string, size: number) => boolean; optional?: boolean }> = {
  psx: { files: ["scph5501.bin", "scph1001.bin", "scph7001.bin", "scph5500.bin", "scph5502.bin", "scph101.bin", "scph7003.bin", "scph1000.bin", "ps1_rom.bin"], test: (n, sz) => /^scph.*\.bin$/.test(n) && sz === 524288 },
  ps2: { test: (n, sz) => /\.bin$/.test(n) && /scph|ps2|bios/.test(n) && sz >= 4 * 1024 * 1024 && sz <= 8 * 1024 * 1024 },
  saturn: { files: ["sega_101.bin", "mpr-17933.bin", "saturn_bios.bin"] },
  segacd: { files: ["bios_cd_u.bin", "bios_cd_e.bin", "bios_cd_j.bin", "us_scd1_9210.bin", "us_scd2_9306.bin", "eu_mcd1_9210.bin", "jp_mcd1_9112.bin"] },
  dreamcast: { files: ["dc_boot.bin"] },
};
/** O arquivo de BIOS do sistema entre os achados, `null` se falta, `undefined` se o sistema não precisa. */
export function biosOf(id: string, found: { name: string; size: number }[]): string | null | undefined {
  const b = BIOS[id];
  if (!b) return undefined;
  const hit = found.find((f) => b.files?.includes(f.name.toLowerCase()) || b.test?.(f.name.toLowerCase(), f.size));
  return hit ? hit.name : null;
}

const INTERNAL = "/storage/emulated/0";
/** As pastas de BIOS de um emulador, com o caminho completo. */
export const biosDirsOf = (m: Manifest) => (m.bios ?? []).map((d) => `${INTERNAL}/${d}`);
/** Todas as pastas de BIOS que a tela 9 lê: a pasta comum (`games/BIOS`) e as de cada emulador. */
export const allBiosDirs = (shared: string[]) => [...new Set([...shared, ...MANIFESTS.flatMap(biosDirsOf)])];

/**
 * A BIOS do sistema para um emulador:
 * - `none`: não precisa (o sistema não pede ou o emulador roda sem);
 * - `ok`: está numa pasta que o emulador lê;
 * - `copy`: só está na pasta comum (`games/BIOS`), falta copiar para a pasta do emulador;
 * - `missing`: as pastas do emulador foram lidas e não tem;
 * - `unknown`: o Iserlohn não consegue ler as pastas do emulador (Android/data) nem achou na pasta comum.
 */
export type BiosState = { state: "none" | "ok" | "copy" | "missing" | "unknown"; file?: string; dir?: string };
export function biosCheck(system: string, m: Manifest, scan: BiosDir[], shared: string[]): BiosState {
  if (!BIOS[system] || m.noBios?.includes(system)) return { state: "none" };
  const own = biosDirsOf(m);
  const inDirs = (dirs: string[]) => {
    for (const d of scan.filter((x) => dirs.includes(x.dir))) {
      const f = biosOf(system, d.files);
      if (f) return { file: f, dir: d.dir };
    }
  };
  const mine = inDirs(own);
  if (mine) return { state: "ok", ...mine };
  const common = inDirs(shared);
  const where = own[0]?.replace(`${INTERNAL}/`, "");
  if (common) return { state: "copy", file: common.file, dir: where };
  const readable = scan.some((x) => own.includes(x.dir) && x.readable);
  return { state: readable ? "missing" : "unknown", dir: where };
}

/** O texto curto da BIOS, para a lista de opções e os Detalhes. */
export const biosText = (b: BiosState) =>
  b.state === "ok"
    ? `BIOS ${b.file} encontrada`
    : b.state === "copy"
      ? `BIOS em games/BIOS · copie para ${b.dir ?? "a pasta do emulador"}`
      : b.state === "missing"
        ? `BIOS faltando${b.dir ? ` em ${b.dir}` : ""}`
        : b.state === "unknown"
          ? "BIOS: não dá para conferir a pasta dele"
          : "";

/**
 * "2467 - Super Robot Taisen - Original Generation (U)(Jam Project)" -> "Super Robot Taisen - Original Generation"
 * Tira a numeração de coleção e as etiquetas entre parênteses e colchetes.
 */
export function displayTitle(stem: string) {
  const t = stem
    .replace(/^\d{3,5}\s+-\s+/, "")
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .trim();
  // "Last Story, The" -> "The Last Story"
  const m = t.match(/^(.*), (The|A|An)$/);
  return m ? `${m[2]} ${m[1]}` : t || stem;
}

/** As etiquetas que o título limpo esconde: região, versão, tradução. */
export function tagsOf(stem: string) {
  return [...stem.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]).filter((t) => !/^\d+(\.\d+)? ?GB$/i.test(t));
}
