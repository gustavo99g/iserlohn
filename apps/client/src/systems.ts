// Sistemas que o Iserlohn conhece. O `id` é o nome da pasta no padrão do ES-DE.
// Para trocar um core, mude aqui (o nome é o do arquivo `<core>_libretro_android.so`).

export type Launcher =
  | { kind: "retroarch"; core: string }
  | { kind: "duckstation" }
  | { kind: "soon"; emulator: string }; // ainda não abre pelo Iserlohn (0.4)

export type SystemDef = {
  id: string;
  name: string;
  maker: string;
  year: number;
  extensions: string[];
  launcher: Launcher;
  /** Proporção da capa (largura / altura), para a grade respeitar o formato de cada console. */
  coverRatio: number;
};

export const SYSTEMS: SystemDef[] = [
  { id: "gb", name: "Game Boy", maker: "Nintendo", year: 1989, extensions: ["gb", "zip", "7z"], launcher: { kind: "retroarch", core: "gambatte" }, coverRatio: 1 },
  { id: "snes", name: "Super Nintendo", maker: "Nintendo", year: 1990, extensions: ["sfc", "smc", "zip", "7z"], launcher: { kind: "retroarch", core: "snes9x" }, coverRatio: 1.38 },
  { id: "segacd", name: "Sega CD", maker: "Sega", year: 1991, extensions: ["cue", "chd", "m3u", "iso"], launcher: { kind: "retroarch", core: "genesis_plus_gx" }, coverRatio: 0.88 },
  { id: "saturn", name: "Saturn", maker: "Sega", year: 1994, extensions: ["m3u", "chd", "cue", "ccd", "iso"], launcher: { kind: "retroarch", core: "mednafen_saturn" }, coverRatio: 0.88 },
  { id: "psx", name: "PlayStation", maker: "Sony", year: 1994, extensions: ["m3u", "chd", "cue", "pbp", "iso", "ecm"], launcher: { kind: "duckstation" }, coverRatio: 1 },
  { id: "wonderswancolor", name: "WonderSwan Color", maker: "Bandai", year: 2000, extensions: ["wsc", "ws", "zip", "7z"], launcher: { kind: "retroarch", core: "mednafen_wswan" }, coverRatio: 0.72 },
  { id: "dreamcast", name: "Dreamcast", maker: "Sega", year: 1998, extensions: ["m3u", "chd", "gdi", "cdi", "cue"], launcher: { kind: "retroarch", core: "flycast" }, coverRatio: 1 },
  { id: "gba", name: "Game Boy Advance", maker: "Nintendo", year: 2001, extensions: ["gba", "zip", "7z"], launcher: { kind: "retroarch", core: "mgba" }, coverRatio: 1 },
  { id: "ps2", name: "PlayStation 2", maker: "Sony", year: 2000, extensions: ["iso", "chd", "cso", "gz"], launcher: { kind: "soon", emulator: "NetherSX2" }, coverRatio: 0.7 },
  { id: "gc", name: "GameCube", maker: "Nintendo", year: 2001, extensions: ["iso", "rvz", "gcz", "ciso"], launcher: { kind: "soon", emulator: "Dolphin" }, coverRatio: 0.7 },
  { id: "psp", name: "PSP", maker: "Sony", year: 2004, extensions: ["iso", "cso", "pbp", "chd"], launcher: { kind: "soon", emulator: "PPSSPP" }, coverRatio: 0.58 },
  { id: "wii", name: "Wii", maker: "Nintendo", year: 2006, extensions: ["iso", "rvz", "wbfs", "wad"], launcher: { kind: "soon", emulator: "Dolphin" }, coverRatio: 0.7 },
  { id: "switch", name: "Switch", maker: "Nintendo", year: 2017, extensions: ["nsp", "xci"], launcher: { kind: "soon", emulator: "Eden" }, coverRatio: 0.62 },
];

export const systemById = (id: string) => SYSTEMS.find((s) => s.id === id);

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
