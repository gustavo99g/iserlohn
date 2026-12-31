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

const titles = new WeakMap<api.Game, string>();
/** Nome do jogo: o do gamelist do ES-DE, se houver; senão, o nome do arquivo limpo. */
export const titleOf = (g: api.Game) => {
  let t = titles.get(g);
  if (t === undefined) titles.set(g, (t = g.meta?.name ?? displayTitle(g.stem)));
  return t;
};

// Um comparador só para o app todo: `localeCompare` com idioma monta um a cada comparação, e ordenar
// milhares de jogos com ele levava quase um segundo no aparelho.
const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });
const exact = new Intl.Collator("pt-BR");
export const byText = exact.compare;
export const byTitle = (a: api.Game, b: api.Game) => collator.compare(titleOf(a), titleOf(b));

const tagged = new WeakMap<api.Game, Entry>();
/** O jogo com o sistema junto. O mesmo jogo devolve sempre o mesmo objeto, para a tela não refazer o que não mudou. */
export const withSystem = (g: api.Game, system: string): Entry => {
  let e = tagged.get(g);
  if (!e) tagged.set(g, (e = { ...g, system }));
  return e;
};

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
export const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort(byText);

/** Letra para o pulo por letra: sem acento, números viram "#". */
export const letterOf = (g: api.Game) => {
  const c = titleOf(g).normalize("NFD").replace(/\p{Diacritic}/gu, "").charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};
