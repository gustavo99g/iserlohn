// Sistemas que o Iserlohn conhece. O `id` é o nome da pasta no padrão do ES-DE.
// Para trocar um core, mude aqui (o nome é o do arquivo `<core>_libretro_android.so`).

export type Launcher =
  | { kind: "retroarch"; core: string }
  | { kind: "duckstation" }
  | { kind: "soon"; emulator: string }; // ainda não abre pelo Iserlohn (0.4)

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
  launcher: Launcher;
  /** Proporção da capa (largura / altura), para a grade respeitar o formato de cada console. */
  coverRatio: number;
};

export const SYSTEMS: SystemDef[] = [
  { id: "gb", short: "GB", desc: "O primeiro portátil da Nintendo. Tela verde, pilhas que duravam semanas e clássicos como Tetris, Link's Awakening e Pokémon.", art: true, name: "Game Boy", maker: "Nintendo", year: 1989, extensions: ["gb", "zip", "7z"], launcher: { kind: "retroarch", core: "gambatte" }, coverRatio: 1 },
  { id: "snes", short: "SNES", desc: "O console 16 bits da Nintendo. Ficou marcado pelos RPGs da Square e por plataformas como Super Mario World e Donkey Kong Country.", art: true, name: "Super Nintendo", maker: "Nintendo", year: 1990, extensions: ["sfc", "smc", "zip", "7z"], launcher: { kind: "retroarch", core: "snes9x" }, coverRatio: 1.38 },
  { id: "segacd", short: "Sega CD", desc: "O acessório de CD do Mega Drive. Trouxe vídeo e áudio de CD, com jogos como Snatcher, Lunar e Sonic CD.", art: true, name: "Sega CD", maker: "Sega", year: 1991, extensions: ["cue", "chd", "m3u", "iso"], launcher: { kind: "retroarch", core: "genesis_plus_gx" }, coverRatio: 0.88 },
  { id: "saturn", short: "Saturn", desc: "O console 32 bits da Sega. Forte em jogos de luta e de arcade, e com RPGs que só saíram no Japão.", art: true, name: "Saturn", maker: "Sega", year: 1994, extensions: ["m3u", "chd", "cue", "ccd", "iso"], launcher: { kind: "retroarch", core: "mednafen_saturn" }, coverRatio: 0.88 },
  { id: "psx", short: "PS1", desc: "A estreia da Sony nos videogames. Popularizou os jogos em CD e os gráficos 3D, com séries como Final Fantasy, Metal Gear e Resident Evil.", art: true, name: "PlayStation", maker: "Sony", year: 1994, extensions: ["m3u", "chd", "cue", "pbp", "iso", "ecm"], launcher: { kind: "duckstation" }, coverRatio: 1 },
  { id: "wonderswancolor", short: "WSC", desc: "O portátil da Bandai, criado por Gunpei Yokoi. Recebeu versões de Final Fantasy e SaGa que ficaram no Japão.", art: true, name: "WonderSwan Color", maker: "Bandai", year: 2000, extensions: ["wsc", "ws", "zip", "7z"], launcher: { kind: "retroarch", core: "mednafen_wswan" }, coverRatio: 0.72 },
  { id: "dreamcast", short: "Dreamcast", desc: "O último console da Sega. Foi o primeiro com modem embutido e teve Shenmue, Jet Set Radio e Skies of Arcadia.", art: true, name: "Dreamcast", maker: "Sega", year: 1998, extensions: ["m3u", "chd", "gdi", "cdi", "cue"], launcher: { kind: "retroarch", core: "flycast" }, coverRatio: 1 },
  { id: "gba", short: "GBA", desc: "O portátil 32 bits da Nintendo. Recebeu versões de muitos clássicos do SNES e séries próprias como Golden Sun e Advance Wars.", art: true, name: "Game Boy Advance", maker: "Nintendo", year: 2001, extensions: ["gba", "zip", "7z"], launcher: { kind: "retroarch", core: "mgba" }, coverRatio: 1 },
  { id: "ps2", short: "PS2", desc: "Um dos consoles mais vendidos da história. Lia DVDs e teve uma biblioteca enorme, de Ōkami a Shadow of the Colossus.", art: true, name: "PlayStation 2", maker: "Sony", year: 2000, extensions: ["iso", "chd", "cso", "gz"], launcher: { kind: "soon", emulator: "NetherSX2" }, coverRatio: 0.7 },
  { id: "gc", short: "GameCube", desc: "O console de mesa da Nintendo que usava mini discos. Teve Metroid Prime, The Wind Waker e versões caprichadas como Skies of Arcadia.", art: true, name: "GameCube", maker: "Nintendo", year: 2001, extensions: ["iso", "rvz", "gcz", "ciso"], launcher: { kind: "soon", emulator: "Dolphin" }, coverRatio: 0.7 },
  { id: "psp", short: "PSP", desc: "O portátil da Sony. Levou para o bolso jogos com cara de console de mesa, como Crisis Core e Monster Hunter.", art: true, name: "PSP", maker: "Sony", year: 2004, extensions: ["iso", "cso", "pbp", "chd"], launcher: { kind: "soon", emulator: "PPSSPP" }, coverRatio: 0.58 },
  { id: "wii", short: "Wii", desc: "O console da Nintendo com controle de movimento. Teve Super Mario Galaxy, Xenoblade Chronicles e The Last Story.", art: true, name: "Wii", maker: "Nintendo", year: 2006, extensions: ["iso", "rvz", "wbfs", "wad"], launcher: { kind: "soon", emulator: "Dolphin" }, coverRatio: 0.7 },
  { id: "switch", short: "Switch", desc: "O híbrido da Nintendo, que funciona na TV e na mão. Aqui ficam os jogos que você abre pelo Eden.", art: true, name: "Switch", maker: "Nintendo", year: 2017, extensions: ["nsp", "xci"], launcher: { kind: "soon", emulator: "Eden" }, coverRatio: 0.62 },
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
};

/** O emulador do sistema já com o core que a pessoa escolheu nas configurações. */
export function launcherFor(def: SystemDef, cores: Record<string, string>): Launcher {
  const l = def.launcher;
  return l.kind === "retroarch" && cores[def.id] ? { kind: "retroarch", core: cores[def.id] } : l;
}

export const launcherLabel = (l: Launcher) =>
  l.kind === "retroarch" ? `RetroArch · ${l.core}` : l.kind === "duckstation" ? "DuckStation" : `${l.emulator} (em breve)`;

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
