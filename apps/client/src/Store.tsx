// Loja (0.5), no visual do protótipo: "1. Explorar (vitrines)" (artboard Main), "1b. Lista de
// desejos" (ListaDesejos), "1c. Jogo do catálogo" (JogoCatalogo) e "7. Busca no catálogo" (Busca).
// O catálogo de cada plataforma vem do IGDB e dos DATs do libretro (catalog.rs). Nada é baixado:
// o jogo que você não tem vai para a lista de desejos, e o que você tem abre para jogar.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import { byText } from "./entries";
import { SYSTEMS, systemById } from "./systems";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";
import "./Store.css";

type Game = api.CatalogGame;

// ---------------------------------------------------------------- nomes

/** O nome sem o que vem entre parênteses ou colchetes. */
function bare(name: string) {
  const s = name.replace(/\([^()[\]]*\)|\[[^()[\]]*\]/g, "");
  if (!/[()[\]]/.test(s)) return s;
  // Aninhados ou sem par: conta um por um, como o Rust.
  let depth = 0;
  let base = "";
  for (const c of name) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
    else if (depth === 0) base += c;
  }
  return base;
}

/** Mesma chave do Rust (`title_key`): sem parênteses, acentos, pontuação e o "The" do começo. */
export function titleKey(name: string) {
  let t = bare(name).split(/\s+/).filter(Boolean).join(" ").toLowerCase().split(", the").join("").split("&").join(" and ");
  if (t.startsWith("the ")) t = t.slice(4);
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]/gu, "");
}

const nameKeys = new WeakMap<Game, string[]>();
/** As chaves de todos os nomes do jogo, feitas uma vez só: a busca passa por elas a cada letra. */
function keysOf(g: Game) {
  let k = nameKeys.get(g);
  if (!k) nameKeys.set(g, (k = [...new Set([g.key, ...[...new Set(g.names.map((n) => bare(n).trim()))].map(titleKey)])]));
  return k;
}

/** Jogo da biblioteca que o índice de posse devolve: o suficiente para abrir e jogar. */
export type Owned = { path: string; system: string };

/** Índice "sistema -> chave do nome -> jogo da biblioteca", para saber o que você já tem. */
export function ownedIndex(library: { id: string; games: { path: string; stem: string; meta?: { name?: string } | null }[] }[] | null, titleOf: (g: never) => string) {
  const idx = new Map<string, Map<string, Owned>>();
  for (const sg of library ?? []) {
    const m = new Map<string, Owned>();
    for (const g of sg.games) {
      const own = { path: g.path, system: sg.id };
      for (const n of [titleOf(g as never), g.stem, g.meta?.name]) {
        if (!n) continue;
        const k = titleKey(n);
        if (k && !m.has(k)) m.set(k, own);
      }
    }
    idx.set(sg.id, m);
  }
  return idx;
}

export const ownedOf = (idx: Map<string, Map<string, Owned>>, g: Game): Owned | undefined => {
  const m = idx.get(g.system);
  if (!m) return undefined;
  for (const k of keysOf(g)) {
    const own = m.get(k);
    if (own) return own;
  }
  return undefined;
};

/**
 * Um jogo por título, entre as plataformas: o mesmo jogo (mesmo id do IGDB, ou o mesmo nome)
 * em várias fica uma vez só. Fica a versão que você tem; se não tem nenhuma, a original (a que
 * saiu antes). A ordem da lista é mantida.
 */
export function dedupe(games: Game[], owned: (g: Game) => Owned | undefined): Game[] {
  const groupOf = (g: Game) => (g.igdbId ? `igdb:${g.igdbId}` : `key:${g.key}`);
  const when = (g: Game) => g.releasedMs ?? (g.year ? Date.UTC(g.year, 11, 31) : Number.MAX_SAFE_INTEGER);
  const best = new Map<string, Game>();
  for (const g of games) {
    const k = groupOf(g);
    const cur = best.get(k);
    if (!cur) {
      best.set(k, g);
      continue;
    }
    const mine = (x: Game) => (owned(x) ? 0 : 1);
    if (mine(g) < mine(cur) || (mine(g) === mine(cur) && when(g) < when(cur))) best.set(k, g);
  }
  // Nomes iguais entre um catálogo com IGDB e um só com DAT também contam como o mesmo jogo.
  const byKey = new Map<string, Game>();
  for (const g of best.values()) {
    const cur = byKey.get(g.key);
    if (!cur || (owned(g) ? 0 : 1) < (owned(cur) ? 0 : 1) || ((!!owned(g) === !!owned(cur)) && when(g) < when(cur))) byKey.set(g.key, g);
  }
  const keep = new Set([...byKey.values()].map((g) => g.id));
  return games.filter((g) => keep.has(g.id));
}

/** Sistemas que têm catálogo (DAT no libretro ou plataforma no IGDB). */
export const CATALOG_SYSTEMS = ["gb", "snes", "gba", "wonderswancolor", "n3ds", "psx", "ps2", "psp", "saturn", "dreamcast", "segacd", "gc", "wii", "switch"].filter((id) => systemById(id));

const shortOf = (system: string) => systemById(system)?.short ?? system.toUpperCase();
const nameOf = (system: string) => systemById(system)?.name ?? system;

// ---------------------------------------------------------------- peças

function Cover({ game, className }: { game: Game; className?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [game.cover]);
  if (!game.cover || broken) {
    return (
      <span className={`store-blank ${className ?? ""}`}>
        <span>{game.title}</span>
      </span>
    );
  }
  return <img className={className} src={game.cover} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

/** Selo no canto da capa: ✓ na biblioteca, ★ na lista de desejos. */
function Badge({ owned, wished }: { owned: boolean; wished: boolean }) {
  if (owned) return <span className="store-badge lib" title="Na biblioteca" aria-label="Na biblioteca">✓</span>;
  if (wished) return <span className="store-badge wish" title="Na lista de desejos" aria-label="Na lista de desejos">★</span>;
  return null;
}

const Back = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" className="sq solid" onClick={onClick} aria-label={label}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 18l-6-6 6-6" />
    </svg>
  </button>
);

const SearchIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);

function Hints({ items }: { items: [string, string, boolean?][] }) {
  return (
    <footer className="hints store-hints">
      {items.map(([k, label, primary]) => (
        <span key={label} className="hint">
          <span className={`key${k.length === 1 ? " round" : ""}${primary ? " primary" : ""}`}>{k}</span>
          {label}
        </span>
      ))}
    </footer>
  );
}

// ---------------------------------------------------------------- 1. Explorar

export type Shelf = { id: string; title: string; sub: string; games: Game[]; more?: () => void };

/** As vitrines, a partir dos catálogos carregados e do que você jogou. */
export function buildShelves({
  catalogs,
  owned,
  wished,
  last,
  onMore,
}: {
  catalogs: api.Catalog[];
  owned: (g: Game) => Owned | undefined;
  wished: Set<string>;
  /** O último jogo jogado (nome e sistema), para "Porque você jogou". */
  last?: { title: string; system: string };
  onMore: (system: string) => void;
}): Shelf[] {
  // Sem repetidos entre as plataformas: o port some das vitrines e fica a versão original.
  const all = dedupe(catalogs.flatMap((c) => c.games), owned);
  const kept = new Set(all.map((g) => g.id));
  const rated = (g: Game, min = 8) => g.rating !== null && g.ratingCount >= min;
  const byRating = (a: Game, b: Game) => (b.rating ?? 0) - (a.rating ?? 0) || b.ratingCount - a.ratingCount;
  const shelves: Shelf[] = [];

  if (last) {
    const lk = titleKey(last.title);
    const src = all.find((g) => g.system === last.system && keysOf(g).includes(lk));
    if (src && (src.genres.length || src.developer)) {
      const score = (g: Game) => (src.developer && g.developer === src.developer ? 2 : 0) + g.genres.filter((x) => src.genres.includes(x)).length;
      const noRatings = !all.some((x) => x.rating !== null);
      const picks = all
        .filter((g) => g.id !== src.id && score(g) >= 2 && !owned(g) && (rated(g, 5) || noRatings))
        .sort((a, b) => score(b) - score(a) || byRating(a, b))
        .slice(0, 14);
      if (picks.length >= 3) shelves.push({ id: "because", title: `Porque você jogou ${src.title}`, sub: src.developer ? "Mesma equipe, mesmo gênero" : "Mesmo gênero", games: picks });
    }
  }

  // A lista de desejos mostra a versão que você guardou, mesmo que seja um port.
  const wishGames = catalogs.flatMap((c) => c.games).filter((g) => wished.has(g.id));
  if (wishGames.length) shelves.push({ id: "wishes", title: "Na sua lista de desejos", sub: "Os que você ainda quer jogar", games: wishGames.slice(0, 14) });

  for (const c of catalogs) {
    const mine = c.games.filter((g) => kept.has(g.id));
    const top = mine.filter((g) => rated(g)).sort(byRating);
    const games = top.length >= 6 ? top : mine.filter((g) => g.regions.some((r) => r === "EUA" || r === "Mundo" || r === "Europa") && g.cover);
    if (!games.length) continue;
    shelves.push({
      id: `sys:${c.system}`,
      title: top.length >= 6 ? `Clássicos do ${nameOf(c.system)}` : `Jogos do ${nameOf(c.system)}`,
      sub: top.length >= 6 ? "Os mais bem avaliados do console" : `${c.games.length} jogos no catálogo`,
      games: games.slice(0, 14),
      more: () => onMore(c.system),
    });
  }

  const gems = all.filter((g) => (g.rating ?? 0) >= 80 && g.ratingCount >= 3 && g.ratingCount <= 30).sort(byRating);
  if (gems.length >= 4) shelves.push({ id: "gems", title: "Joias escondidas", sub: "Bem avaliados e pouco lembrados", games: gems.slice(0, 14) });

  const japan = all.filter((g) => g.regions.length > 0 && g.regions.every((r) => r === "Japão") && rated(g, 3)).sort(byRating);
  if (japan.length >= 4) shelves.push({ id: "japan", title: "Só saíram no Japão", sub: "Muitos têm tradução feita por fãs", games: japan.slice(0, 14) });

  return shelves;
}

export type Hero = { title: string; system: string; cover?: string; shot?: string; playtime: string; when: string; note: string };

/**
 * Tela 1: "Continue de onde parou" e as vitrines. ▲▼ troca de vitrine, ◀▶ anda nos jogos, A abre,
 * X põe ou tira da lista de desejos, Y busca, R1 vai para a Biblioteca, START abre o menu.
 */
export function Explore({
  hero,
  shelves,
  loading,
  owned,
  wished,
  syncState,
  paused,
  menuOpen,
  onMenu,
  onPlayHero,
  onHeroDetails,
  onOpen,
  onWish,
  onSearch,
  onLibrary,
  sound,
}: {
  hero?: Hero;
  shelves: Shelf[];
  /** Plataformas cujo catálogo ainda está sendo montado. */
  loading: string[];
  owned: (g: Game) => Owned | undefined;
  wished: Set<string>;
  /** "ok", "off" (servidor fora), "token" (recusado) ou "none" (sem servidor). */
  syncState: "ok" | "off" | "token" | "none";
  paused: boolean;
  menuOpen: boolean;
  onMenu: () => void;
  onPlayHero: () => void;
  onHeroDetails: () => void;
  onOpen: (g: Game, shelf: string) => void;
  onWish: (g: Game) => void;
  onSearch: () => void;
  onLibrary: () => void;
  sound: (s: Sound) => void;
}) {
  // Linha 0 é o destaque (quando há); as outras são as vitrines. A coluna `shelf.games.length` é o "Ver tudo".
  const rows = (hero ? 1 : 0) + shelves.length;
  const [focus, setFocus] = useState({ row: 0, col: 0 });
  const row = Math.min(focus.row, Math.max(0, rows - 1));
  const shelfAt = (r: number) => shelves[r - (hero ? 1 : 0)];
  const widthOf = (r: number) => (hero && r === 0 ? 2 : (shelfAt(r)?.games.length ?? 0) + (shelfAt(r)?.more ? 1 : 0));
  const col = Math.min(focus.col, Math.max(0, widthOf(row) - 1));
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current?.querySelector<HTMLElement>("[data-f='1']");
    // A vitrine inteira (título e nomes) na tela, e o jogo em foco dentro da fileira.
    el?.closest("section")?.scrollIntoView({ block: "nearest" });
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [row, col]);

  const activate = () => {
    if (hero && row === 0) return col === 0 ? onPlayHero() : onHeroDetails();
    const s = shelfAt(row);
    if (!s) return;
    if (col >= s.games.length) return s.more?.();
    onOpen(s.games[col], s.title);
  };

  useInput((a: Action) => {
    if (paused || menuOpen) return;
    if (a === "up" || a === "down") {
      const r = Math.max(0, Math.min(rows - 1, row + (a === "up" ? -1 : 1)));
      if (r !== row) sound("move");
      setFocus({ row: r, col: Math.min(col, Math.max(0, widthOf(r) - 1)) });
    } else if (a === "left" || a === "right") {
      const c = Math.max(0, Math.min(widthOf(row) - 1, col + (a === "left" ? -1 : 1)));
      if (c !== col) sound("move");
      setFocus({ row, col: c });
    } else if (a === "a") {
      sound("ok");
      activate();
    } else if (a === "x") {
      const g = shelfAt(row)?.games[col];
      if (g && !owned(g)) {
        sound("ok");
        onWish(g);
      }
    } else if (a === "y") {
      sound("ok");
      onSearch();
    } else if (a === "r1" || a === "b") {
      sound("move");
      onLibrary();
    } else if (a === "start") {
      sound("ok");
      onMenu();
    }
  });

  return (
    <div className="screen store">
      <header className="topbar">
        <span className="brand">
          <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#c8e0f4" strokeWidth="1.8">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18" />
            <path d="M6.5 12a5.5 5.5 0 0 1 11 0" />
            <circle cx="12" cy="12" r="1.7" fill="#e8a840" stroke="none" />
          </svg>
          Iserlohn
        </span>
        <nav className="tabs" aria-label="Seções">
          <span className="tab-key">L1</span>
          <span className="tab on">Explorar</span>
          <button type="button" className="tab" onClick={onLibrary}>
            Biblioteca
          </button>
          <span className="tab-key">R1</span>
        </nav>
        <div className="top-right">
          <span className={`sync-pill ${syncState}`} title="Saves">
            <span className="dot" />
            {syncState === "ok" ? "Sync ok" : syncState === "off" ? "Servidor fora" : syncState === "token" ? "Token errado" : "Só neste aparelho"}
          </span>
          <button type="button" className="sq solid" onClick={onSearch} aria-label="Buscar">
            <SearchIcon />
          </button>
          <button type="button" className={`menu-btn${menuOpen ? " open" : ""}`} onClick={onMenu} aria-label="Menu" aria-expanded={menuOpen}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span className="menu-btn-key">START</span>
          </button>
        </div>
      </header>

      <div className="store-scroll" ref={scrollRef}>
        {hero && (
          <section className="store-hero">
            <span className="hero-corner tl" />
            <span className="hero-corner tr" />
            <span className="hero-corner bl" />
            <span className="hero-corner br" />
            {(hero.shot ?? hero.cover) && <img className="hero-shot" src={api.fileUrl(hero.shot ?? hero.cover)} alt="" />}
            <div className="hero-shade" aria-hidden="true" />
            <div className="hero-text">
              <span className="hero-eyebrow">Continue de onde parou</span>
              <h1>{hero.title}</h1>
              <span className="hero-facts">
                <span>{shortOf(hero.system)}</span>
                <span>{hero.playtime}</span>
                <span className="ok">{hero.when}</span>
              </span>
              <p>{hero.note}</p>
              <div className="hero-actions">
                {["Jogar", "Detalhes"].map((label, i) => {
                  const on = row === 0 && col === i;
                  return (
                    <button key={label} type="button" data-f={on ? "1" : "0"} className={`btn-big${i === 0 ? " primary" : ""}${on ? " on" : ""}`} onClick={i === 0 ? onPlayHero : onHeroDetails}>
                      {on && <span className="isl-corners" aria-hidden="true" />}
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {shelves.map((s, si) => {
          const r = si + (hero ? 1 : 0);
          return (
            <section key={s.id} className="store-shelf">
              <div className="shelf-head">
                <h2>{s.title}</h2>
                <span className="sub">{s.sub}</span>
                {s.more && <span className="more">Ver tudo ›</span>}
              </div>
              <div className="shelf-row">
                {s.games.map((g, gi) => {
                  const on = row === r && col === gi;
                  return (
                    <button key={g.id} type="button" data-f={on ? "1" : "0"} className={`store-tile${on ? " on" : ""}`} aria-label={g.title} onClick={() => onOpen(g, s.title)}>
                      {on && <span className="isl-corners" aria-hidden="true" />}
                      <span className="tile-art">
                        <Cover game={g} />
                        <Badge owned={!!owned(g)} wished={wished.has(g.id)} />
                      </span>
                      <span className="tile-title">{g.title}</span>
                      <span className="tile-sys">{shortOf(g.system)}</span>
                    </button>
                  );
                })}
                {s.more && (
                  <button type="button" data-f={row === r && col === s.games.length ? "1" : "0"} className={`store-tile more${row === r && col === s.games.length ? " on" : ""}`} onClick={s.more}>
                    {row === r && col === s.games.length && <span className="isl-corners" aria-hidden="true" />}
                    <span className="tile-art">Ver tudo ›</span>
                  </button>
                )}
              </div>
            </section>
          );
        })}

        {loading.length > 0 && (
          <p className="store-loading">
            Montando o catálogo {loading.length === 1 ? `do ${nameOf(loading[0])}` : `de ${loading.map(shortOf).join(", ")}`}… Na primeira vez demora um pouco; depois abre na hora.
          </p>
        )}
        {!loading.length && !shelves.length && (
          <p className="store-loading">Nenhum catálogo carregou. Confira a internet e abra o Explorar de novo. Sem a chave do IGDB, o catálogo vem só dos DATs do libretro, sem notas.</p>
        )}
      </div>

      <Hints
        items={[
          ["A", "Abrir", true],
          ["X", "Lista de desejos"],
          ["START", "Menu"],
          ["Y", "Buscar"],
          ["R1", "Biblioteca"],
        ]}
      />
    </div>
  );
}

// ---------------------------------------------------------------- 1c. Jogo do catálogo

/**
 * Tela 1c: um jogo do catálogo. Se você tem a ROM, "Jogar" abre como na biblioteca; se não tem,
 * o botão põe ou tira da lista de desejos. ◀▶ escolhe o botão, A confirma, X lista, B volta.
 */
export function CatalogPage({
  game,
  from,
  owned,
  wished,
  romsDir,
  onPlay,
  onLibrary,
  onWish,
  onBack,
  sound,
  paused,
}: {
  game: Game;
  /** De onde veio, para o caminho no topo ("Explorar / Joias escondidas"). */
  from: string;
  owned?: Owned;
  wished: boolean;
  romsDir: string;
  onPlay: () => void;
  onLibrary: () => void;
  onWish: () => void;
  onBack: () => void;
  sound: (s: Sound) => void;
  paused?: boolean;
}) {
  const actions = owned
    ? [
        { label: "Jogar", act: onPlay, primary: true },
        { label: "Ver na biblioteca", act: onLibrary },
      ]
    : [{ label: wished ? "✓ Na lista de desejos" : "Adicionar à lista de desejos", act: onWish, primary: !wished, wish: true }];
  const [focus, setFocus] = useState(0);
  const f = Math.min(focus, actions.length - 1);

  useInput((a: Action) => {
    if (paused) return;
    if (a === "left" || a === "right") {
      const n = Math.max(0, Math.min(actions.length - 1, f + (a === "left" ? -1 : 1)));
      if (n !== f) sound("move");
      setFocus(n);
    } else if (a === "a") {
      sound("ok");
      actions[f].act();
    } else if (a === "x" && !owned) {
      sound("ok");
      onWish();
    } else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  const bg = game.art ?? game.screenshot;
  const chips = [
    [game.developer, game.publisher].filter((x, i, all) => x && all.indexOf(x) === i).join(" · "),
    game.players,
    game.regions.length ? `Versões: ${game.regions.slice(0, 4).join(", ")}${game.regions.length > 4 ? "…" : ""}` : "",
    game.rating !== null ? `Nota ${Math.round(game.rating)} (${game.ratingCount} ${game.ratingCount === 1 ? "avaliação" : "avaliações"})` : "",
  ].filter(Boolean) as string[];
  const folder = `${romsDir || "games"}/${game.system}`;

  return (
    <div className="screen store-game">
      {bg && <img className="store-game-bg" src={bg} alt="" aria-hidden="true" />}
      <div className="store-game-shade" aria-hidden="true" />
      <header className="topbar store-game-top">
        <Back onClick={onBack} label="Voltar para Explorar" />
        <span className="crumb">Explorar / {from}</span>
        <span className={`store-pill${owned ? " ok" : ""}`}>{owned ? "Na sua biblioteca" : "Só no catálogo · você ainda não tem"}</span>
      </header>
      <div className="store-game-body">
        <div className="store-game-art">
          <Cover game={game} className="store-game-cover" />
          {game.screenshot && <img className="store-game-shot" src={game.screenshot} alt={`Tela de ${game.title}`} />}
        </div>
        <div className="store-game-info">
          <span className="eyebrow">{[shortOf(game.system), game.year, game.genres.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</span>
          <h1>{game.title}</h1>
          {game.summary && <p className="store-game-desc">{game.summary}</p>}
          {chips.length > 0 && (
            <div className="store-chips">
              {chips.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
          )}
          <div className="store-game-actions">
            {actions.map((x, i) => (
              <button key={x.label} type="button" className={`btn-big${x.primary ? " primary" : ""}${"wish" in x && wished ? " wished" : ""}${i === f ? " on" : ""}`} onClick={x.act}>
                {i === f && <span className="isl-corners" aria-hidden="true" />}
                {x.label}
              </button>
            ))}
          </div>
          {!owned && (
            <div className="store-status">
              <span className="strong">Você ainda não tem este jogo</span>
              <span>
                Coloque a ROM em {folder} e ele aparece na biblioteca na próxima leitura, já pronto para jogar.{" "}
                {wished ? "Até lá, fica na lista de desejos." : "Enquanto isso, guarde na lista de desejos para não esquecer."}
              </span>
            </div>
          )}
        </div>
      </div>
      <Hints items={owned ? [["A", "Jogar", true], ["B", "Voltar"]] : [["A", wished ? "Tirar da lista" : "Adicionar à lista", true], ["B", "Voltar"]]} />
    </div>
  );
}

// ---------------------------------------------------------------- 1b. Lista de desejos

/** Tela 1b: ▲▼ escolhe, A abre o jogo, Y tira da lista, B volta. */
export function Wishlist({
  wishes,
  owned,
  onOpen,
  onRemove,
  onBack,
  sound,
  paused,
}: {
  wishes: { game: Game; addedAt: number }[];
  owned: (g: Game) => Owned | undefined;
  onOpen: (g: Game) => void;
  onRemove: (g: Game) => void;
  onBack: () => void;
  sound: (s: Sound) => void;
  paused?: boolean;
}) {
  const [sel, setSel] = useState(0);
  const i = Math.min(sel, Math.max(0, wishes.length - 1));
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.children[i]?.scrollIntoView({ block: "nearest" });
  }, [i]);
  const ready = wishes.filter((w) => owned(w.game)).length;

  useInput((a: Action) => {
    if (paused) return;
    if (a === "up" || a === "down") {
      const n = Math.max(0, Math.min(wishes.length - 1, i + (a === "up" ? -1 : 1)));
      if (n !== i) sound("move");
      setSel(n);
    } else if (a === "a" && wishes[i]) {
      sound("ok");
      onOpen(wishes[i].game);
    } else if (a === "y" && wishes[i]) {
      sound("back");
      onRemove(wishes[i].game);
    } else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  const added = (at: number) => {
    const days = Math.floor((Date.now() - at) / 86400000);
    if (days <= 0) return "adicionado hoje";
    if (days === 1) return "adicionado ontem";
    if (days < 14) return `adicionado há ${days} dias`;
    if (days < 60) return `adicionado há ${Math.round(days / 7)} semanas`;
    return `adicionado em ${new Date(at).toLocaleDateString("pt-BR")}`;
  };

  return (
    <div className="screen store-wishes">
      <header className="topbar store-sub-top">
        <Back onClick={onBack} label="Voltar para Explorar" />
        <span className="crumb">Explorar /</span>
        <h1>Lista de desejos</h1>
        <span className="count">
          {wishes.length} {wishes.length === 1 ? "jogo" : "jogos"}
          {ready ? ` · ${ready} pronto${ready === 1 ? "" : "s"} pra jogar` : ""}
        </span>
      </header>
      <section className="wishes-body">
        <span className="wishes-intro">Jogos que você quer, mas ainda não estão na sua biblioteca. Adicione pela busca ou pelos detalhes de um jogo no Explorar.</span>
        {wishes.length === 0 ? (
          <div className="wish-row empty">A lista está vazia. No Explorar, aperte X num jogo para guardar aqui.</div>
        ) : (
          <div className="wishes-list" ref={listRef}>
            {wishes.map((w, n) => {
              const has = !!owned(w.game);
              return (
                <button key={w.game.id} type="button" className={`wish-row${n === i ? " on" : ""}`} onClick={() => (n === i ? onOpen(w.game) : setSel(n))}>
                  <span className="wish-art">
                    <Cover game={w.game} />
                  </span>
                  <span className="wish-text">
                    <span className="title">{w.game.title}</span>
                    <span className="meta">{[shortOf(w.game.system), w.game.year, added(w.addedAt)].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className={`badge${has ? " ok" : " muted"}`}>{has ? "Pronto pra jogar" : "Falta a ROM"}</span>
                </button>
              );
            })}
          </div>
        )}
        <p className="wishes-note">Quando a ROM de um desses jogos aparecer no cartão, ele fica "Pronto pra jogar" e abre direto daqui.</p>
      </section>
      <Hints
        items={[
          ["A", "Ver detalhes", true],
          ["Y", "Remover da lista"],
          ["B", "Voltar"],
        ]}
      />
    </div>
  );
}

// ---------------------------------------------------------------- 7. Busca e plataforma

const DECADES = ["Qualquer", "Anos 80", "Anos 90", "Anos 2000", "Anos 2010"];
const decadeOf = (y: number | null) => (y ? `Anos ${y >= 2000 ? String(y).slice(0, 3) + "0" : String(y).slice(2, 3) + "0"}` : "");
const REGIONS = ["Qualquer", "EUA", "Europa", "Japão", "Brasil"];
const SHOWN = 60;
const COLS = 5;

/**
 * Tela 7: busca no catálogo inteiro e, com a plataforma escolhida, a loja daquela plataforma.
 * O foco começa na grade. ▲ no topo da grade sobe para os filtros e daí para o campo de busca;
 * A no campo abre o teclado. X cicla o filtro em foco, A abre o jogo, B volta.
 */
export function Search({
  catalogs,
  loading,
  initialSystem,
  owned,
  wished,
  onLoad,
  onOpen,
  onBack,
  sound,
  paused,
}: {
  catalogs: Record<string, api.Catalog>;
  loading: string[];
  initialSystem?: string;
  owned: (g: Game) => Owned | undefined;
  wished: Set<string>;
  /** Pede o catálogo de uma plataforma ainda não carregada. */
  onLoad: (system: string) => void;
  onOpen: (g: Game, from: string) => void;
  onBack: () => void;
  sound: (s: Sound) => void;
  paused?: boolean;
}) {
  const [q, setQ] = useState("");
  const [system, setSystem] = useState(initialSystem ?? "");
  const [genre, setGenre] = useState("");
  const [decade, setDecade] = useState(DECADES[0]);
  const [region, setRegion] = useState(REGIONS[0]);
  const [mine, setMine] = useState(false);
  const [zone, setZone] = useState<"input" | "filters" | "grid">("grid");
  const [fi, setFi] = useState(0);
  const [gi, setGi] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (system && !catalogs[system]) onLoad(system);
    // Só quando a plataforma muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [system]);

  // Numa plataforma, todos os jogos dela; em todas, cada jogo uma vez (a versão original).
  const pool = useMemo(
    () => (system ? (catalogs[system]?.games ?? []) : dedupe(Object.values(catalogs).flatMap((c) => c.games), owned)),
    [catalogs, system, owned],
  );
  const genres = useMemo(() => ["", ...[...new Set(pool.flatMap((g) => g.genres))].sort(byText)], [pool]);
  // O campo mostra a letra na hora; a lista vem logo atrás, sem segurar a digitação.
  const qk = titleKey(useDeferredValue(q));
  const results = useMemo(() => {
    const list = pool.filter(
      (g) =>
        (!qk || keysOf(g).some((k) => k.includes(qk))) &&
        (!genre || g.genres.includes(genre)) &&
        (decade === DECADES[0] || decadeOf(g.year) === decade) &&
        (region === REGIONS[0] || g.regions.includes(region)) &&
        (!mine || owned(g)),
    );
    const starts = (g: Game) => (qk && g.key.startsWith(qk) ? 0 : 1);
    return list.sort((a, b) => starts(a) - starts(b) || (b.rating ?? -1) - (a.rating ?? -1) || byText(a.title, b.title));
  }, [pool, qk, genre, decade, region, mine, owned]);
  const shown = results.slice(0, SHOWN);
  const g = Math.min(gi, Math.max(0, shown.length - 1));

  const systems = ["", ...CATALOG_SYSTEMS];
  const filters: { label: string; value: string; cycle: (d: number) => void }[] = [
    { label: "Plataforma", value: system ? shortOf(system) : "Todas", cycle: (d) => setSystem(systems[(systems.indexOf(system) + d + systems.length) % systems.length]) },
    { label: "Gênero", value: genre || "Todos", cycle: (d) => setGenre(genres[(genres.indexOf(genre) + d + genres.length) % genres.length]) },
    { label: "Ano", value: decade, cycle: (d) => setDecade(DECADES[(DECADES.indexOf(decade) + d + DECADES.length) % DECADES.length]) },
    { label: "Região", value: region, cycle: (d) => setRegion(REGIONS[(REGIONS.indexOf(region) + d + REGIONS.length) % REGIONS.length]) },
  ];
  // Depois dos 4 filtros: "Só o que tenho" (4) e "Limpar filtros" (5).
  const clear = () => {
    setSystem("");
    setGenre("");
    setDecade(DECADES[0]);
    setRegion(REGIONS[0]);
    setMine(false);
  };
  const pressFilter = (i: number, d = 1) => {
    if (i < 4) filters[i].cycle(d);
    else if (i === 4) setMine(!mine);
    else clear();
    setGi(0);
  };

  useEffect(() => {
    if (zone === "grid") gridRef.current?.children[g]?.scrollIntoView({ block: "nearest" });
  }, [zone, g]);

  useInput((a: Action) => {
    if (paused) return;
    if (document.activeElement === inputRef.current) {
      if (a === "a" || a === "b" || a === "down") {
        inputRef.current?.blur();
        setZone(a === "down" ? "filters" : "input");
      }
      return;
    }
    if (a === "b") {
      sound("back");
      onBack();
      return;
    }
    if (zone === "input") {
      if (a === "a") inputRef.current?.focus();
      else if (a === "down") {
        sound("move");
        setZone("filters");
      }
    } else if (zone === "filters") {
      if (a === "left" || a === "right") {
        sound("move");
        setFi(Math.max(0, Math.min(5, fi + (a === "left" ? -1 : 1))));
      } else if (a === "a" || a === "x") {
        sound("ok");
        pressFilter(fi);
      } else if (a === "up") {
        sound("move");
        setZone("input");
      } else if (a === "down" && shown.length) {
        sound("move");
        setZone("grid");
      }
    } else {
      if (a === "left" || a === "right" || a === "up" || a === "down") {
        const d = a === "left" ? -1 : a === "right" ? 1 : a === "up" ? -COLS : COLS;
        if (a === "up" && g < COLS) {
          sound("move");
          return setZone("filters");
        }
        const n = Math.max(0, Math.min(shown.length - 1, g + d));
        if (n !== g) sound("move");
        setGi(n);
      } else if (a === "a" && shown[g]) {
        sound("ok");
        onOpen(shown[g], system ? nameOf(system) : "Busca");
      } else if (a === "x") {
        sound("move");
        setZone("filters");
      } else if (a === "y") {
        sound("ok");
        setZone("input");
        inputRef.current?.focus();
      }
    }
  });

  const none = system ? !catalogs[system] : Object.keys(catalogs).length === 0;
  const waiting = none && (system ? loading.includes(system) : loading.length > 0);
  const mineCount = useMemo(() => results.filter((x) => owned(x)).length, [results, owned]);
  const label = waiting
    ? `Montando o catálogo ${system ? `do ${nameOf(system)}` : ""}…`
    : `${results.length} ${results.length === 1 ? "jogo" : "jogos"}${q ? ` para “${q}”` : ""} ${system ? `no ${nameOf(system)}` : "nos catálogos carregados"} · ${mineCount} na sua biblioteca${results.length > SHOWN ? ` · mostrando os ${SHOWN} primeiros` : ""}`;

  return (
    <div className="screen store-search">
      <header className="topbar store-sub-top">
        <Back onClick={onBack} label="Voltar" />
        <label className={`search-box${zone === "input" ? " on" : ""}`}>
          <SearchIcon />
          <input
            ref={inputRef}
            type="search"
            value={q}
            placeholder={system ? `Buscar no ${nameOf(system)}` : "Buscar jogos"}
            aria-label="Buscar jogos"
            onChange={(e) => {
              setQ(e.target.value);
              setGi(0);
            }}
            onFocus={() => setZone("input")}
            onKeyDown={(e) => {
              // Com o campo em foco o useInput ignora o teclado: Enter, Esc e ▼ saem do campo.
              if (e.key === "Enter" || e.key === "Escape" || e.key === "ArrowDown") {
                e.preventDefault();
                inputRef.current?.blur();
                setZone(e.key === "ArrowDown" ? "filters" : "input");
              }
            }}
          />
        </label>
      </header>

      <div className="search-filters">
        {filters.map((x, i) => (
          <button key={x.label} type="button" className={`filter${i === 0 ? (system ? " set" : "") : i === 1 ? (genre ? " set" : "") : i === 2 ? (decade !== DECADES[0] ? " set" : "") : region !== REGIONS[0] ? " set" : ""}${zone === "filters" && fi === i ? " on" : ""}`} onClick={() => pressFilter(i)}>
            {zone === "filters" && fi === i && <span className="isl-corners" aria-hidden="true" />}
            <span className="k">{x.label}</span>
            <span>{x.value}</span>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        ))}
        <button type="button" className={`filter${mine ? " set" : ""}${zone === "filters" && fi === 4 ? " on" : ""}`} onClick={() => pressFilter(4)}>
          {zone === "filters" && fi === 4 && <span className="isl-corners" aria-hidden="true" />}
          Só o que tenho
        </button>
        <button type="button" className={`filter clear${zone === "filters" && fi === 5 ? " on" : ""}`} onClick={() => pressFilter(5)}>
          {zone === "filters" && fi === 5 && <span className="isl-corners" aria-hidden="true" />}
          Limpar filtros
        </button>
      </div>

      <section className="search-results">
        <span className="search-count">{label}</span>
        {!waiting && none ? (
          <div className="search-empty">Não deu para montar o catálogo agora. Confira a rede e escolha a plataforma de novo.</div>
        ) : !waiting && results.length === 0 ? (
          <div className="search-empty">Nenhum jogo com esses filtros. Tente limpar algum.</div>
        ) : (
          <div className="search-grid" ref={gridRef}>
            {shown.map((x, i) => {
              const on = zone === "grid" && i === g;
              return (
                <button key={x.id} type="button" className={`search-tile${on ? " on" : ""}`} onClick={() => onOpen(x, system ? nameOf(system) : "Busca")}>
                  {on && <span className="isl-corners" aria-hidden="true" />}
                  <span className="tile-art">
                    <Cover game={x} />
                    <Badge owned={!!owned(x)} wished={wished.has(x.id)} />
                  </span>
                  <span className="title">{x.title}</span>
                  <span className="meta">{[shortOf(x.system), x.year, x.regions[0]].filter(Boolean).join(" · ")}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <Hints
        items={[
          ["A", "Abrir", true],
          ["X", "Filtros"],
          ["Y", "Digitar"],
          ["B", "Voltar"],
        ]}
      />
    </div>
  );
}

export { SYSTEMS };
