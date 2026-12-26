// O jogo como as telas usam (com o sistema junto), as prateleiras e o que se tira do nome e dos dados.
import * as api from "./api";
import { Launcher, SystemDef, displayTitle } from "./systems";

/** Um jogo já com o sistema, para a prateleira de favoritos misturar consoles. */
export type Entry = api.Game & { system: string };
/** `all`: os jogos sem filtro (para montar as opções de gênero e década); `games`: os que aparecem. */
export type Shelf = { id: string; name: string; subtitle: string; def?: SystemDef; games: Entry[]; all: Entry[] };
export type Filter = { genre?: string; decade?: string };

export const FAVS = "favorites";
export const COLS = 5;
/** Largura das miniaturas: a grade e o painel da capa. */
export const TILE_W = 320;
export const PANEL_W = 640;

/** Nome do jogo: o do gamelist do ES-DE, se houver; senão, o nome do arquivo limpo. */
export const titleOf = (g: api.Game) => g.meta?.name ?? displayTitle(g.stem);
/** O emulador que abre o jogo e os nomes que o Rust usa para achar os saves dele. */
export const emuOf = (g: api.Game, l: Launcher) => ({
  id: l.kind === "app" ? l.app.id : "retroarch",
  name: l.kind === "app" ? l.app.name : "RetroArch",
  names: [titleOf(g), g.stem, ...(g.discs ?? []).map((d) => d.split("/").pop() ?? d)],
  core: l.kind === "retroarch" ? l.core : undefined,
});

/** Gênero principal ("Role Playing Game / Action" -> "Role Playing Game"). */
export const genreOf = (g: api.Game) => g.meta?.genre?.split(/[/,]/)[0].trim() || undefined;
/** "1995" -> "1990" (anos 90). */
export const decadeOf = (g: api.Game) => (g.meta?.year && /^\d{4}/.test(g.meta.year) ? `${g.meta.year.slice(0, 3)}0` : undefined);
export const passes = (g: api.Game, f?: Filter) => !f || ((!f.genre || genreOf(g) === f.genre) && (!f.decade || decadeOf(g) === f.decade));
export const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "pt-BR"));

/** Letra para o pulo por letra: sem acento, números viram "#". */
export const letterOf = (g: api.Game) => {
  const c = titleOf(g).normalize("NFD").replace(/\p{Diacritic}/gu, "").charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};
