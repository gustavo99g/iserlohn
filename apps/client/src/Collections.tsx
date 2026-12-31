// Coleções no visual do protótipo: "12. Coleções" (artboard Colecoes) e "12b. Coleção aberta"
// (ColecaoAberta), mais o menu do Start (o mesmo menu do cabeçalho do protótipo, com o que já existe).
// A tela de escolher jogos não tem artboard: usa as peças do Guia de estilo e do Primeiro uso.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as store from "./store";
import { byTitle, titleOf } from "./entries";
import type { Entry } from "./entries";
import { SYSTEMS, systemById } from "./systems";
import { Thumb } from "./Thumb";
import { Action, useInput } from "./useInput";
import { useWindow } from "./useWindow";
import type { Sound } from "./sound";

export const RECENT = "auto:recent";
export const ALL = "auto:all";
const RECENT_DAYS = 30;

const hours = (ms: number) => `${Math.round(ms / 3600000)} h`;
const Key = ({ b, primary }: { b: string; primary?: boolean }) => <span className={`key round${primary ? " primary" : ""}`}>{b}</span>;
const Back = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" className="sq solid" onClick={onClick} aria-label={label}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 18l-6-6 6-6" />
    </svg>
  </button>
);

/** Os jogos de uma coleção automática ou sua, na ordem em que foram guardados. */
export function collectionGames(id: string, entries: Entry[], plays: Record<string, store.PlayRecord>, collections: store.Collection[]): Entry[] {
  if (id === ALL) return entries;
  if (id === RECENT) {
    const since = Date.now() - RECENT_DAYS * 86400000;
    return entries.filter((g) => (plays[g.path]?.lastAt ?? 0) >= since).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt);
  }
  const c = collections.find((x) => x.id === id);
  if (!c) return [];
  const byPath = new Map(entries.map((g) => [g.path, g]));
  return c.games.map((p) => byPath.get(p)).filter((g): g is Entry => !!g);
}

const stats = (games: Entry[], plays: Record<string, store.PlayRecord>) => ({
  games: games.length,
  systems: new Set(games.map((g) => g.system)).size,
  ms: games.reduce((t, g) => t + (plays[g.path]?.totalMs ?? 0), 0),
});

/** Menu do Start, como o do cabeçalho do protótipo: ▲▼ escolhe, A abre, B ou Start fecha. */
export function StartMenu({
  onCollections,
  onWishes,
  wishCount,
  onSettings,
  onClose,
  sound,
}: {
  onCollections: () => void;
  /** Lista de desejos da loja (artboard Main, menu do START). */
  onWishes?: () => void;
  wishCount?: number;
  onSettings: () => void;
  onClose: () => void;
  sound: (s: Sound) => void;
}) {
  const items: { label: string; act: () => void; icon: React.ReactNode; count?: number }[] = [
    { label: "Coleções", act: onCollections, icon: <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" /> },
    ...(onWishes ? [{ label: "Lista de desejos", act: onWishes, icon: <path d="M6 3h12v18l-6-4-6 4z" />, count: wishCount }] : []),
    {
      label: "Configurações",
      act: onSettings,
      icon: (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
        </>
      ),
    },
  ];
  const [i, setI] = useState(0);
  useInput((a: Action) => {
    if (a === "up" || a === "down") {
      const n = Math.max(0, Math.min(items.length - 1, i + (a === "up" ? -1 : 1)));
      if (n !== i) sound("move");
      setI(n);
    } else if (a === "a") {
      sound("ok");
      items[i].act();
    } else if (a === "b" || a === "start") {
      sound("back");
      onClose();
    }
  });
  return (
    <div className="start-menu" role="menu">
      <span className="start-menu-title">Menu</span>
      {items.map((x, n) => (
        <button key={x.label} type="button" role="menuitem" className={n === i ? "on" : ""} onClick={x.act}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={n === i ? "#0f1620" : "#9fb7cc"} strokeWidth="2" strokeLinecap="round">
            {x.icon}
          </svg>
          {x.label}
          {!!x.count && <span className="start-menu-count">{x.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Capas empilhadas (Jogados recentemente) ou em grade 2x2 (Todos os jogos), como no protótipo. */
function AutoCovers({ games, mode }: { games: Entry[]; mode: "stack" | "grid" }) {
  const covers = games.filter((g) => g.media.cover);
  if (mode === "stack") {
    const three = covers.slice(0, 3).reverse();
    return (
      <span className="auto-art">
        {three.map((g, i) => (
          <span key={g.path} className="auto-cover" style={{ width: 90, height: 120, left: 34 + i * 30 + (3 - three.length) * 30, top: 14 + (2 - i) * 4, opacity: i === three.length - 1 ? 1 : 0.55 + i * 0.2 }}>
            <Thumb path={g.media.cover!} width={180} alt="" />
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="auto-art">
      {covers.slice(0, 4).map((g, i) => (
        <span key={g.path} className="auto-cover" style={{ width: 64, height: 64, left: 37 + (i % 2) * 70, top: 11 + Math.floor(i / 2) * 70 }}>
          <Thumb path={g.media.cover!} width={128} alt="" />
        </span>
      ))}
    </span>
  );
}

/** Tela 12: coleções automáticas e as suas. */
export function CollectionsHome({
  entries,
  plays,
  collections,
  onOpen,
  onNew,
  onBack,
  sound,
  paused,
}: {
  entries: Entry[];
  plays: Record<string, store.PlayRecord>;
  collections: store.Collection[];
  onOpen: (id: string) => void;
  onNew: () => void;
  onBack: () => void;
  sound: (s: Sound) => void;
  paused: boolean;
}) {
  const recent = collectionGames(RECENT, entries, plays, collections);
  const mostPlayed = [...entries].sort((a, b) => (plays[b.path]?.totalMs ?? 0) - (plays[a.path]?.totalMs ?? 0));
  const last = recent[0];
  const autos = [
    {
      id: RECENT,
      name: "Jogados recentemente",
      desc: last ? `O que você abriu nos últimos ${RECENT_DAYS} dias. O último foi ${titleOf(last)}, ${store.formatWhen(plays[last.path].lastAt)}.` : `O que você abrir nos próximos ${RECENT_DAYS} dias aparece aqui.`,
      ...stats(recent, plays),
      art: <AutoCovers games={recent} mode="stack" />,
    },
    { id: ALL, name: "Todos os jogos", desc: "Toda a sua biblioteca, de todos os sistemas, num lugar só.", ...stats(entries, plays), art: <AutoCovers games={mostPlayed} mode="grid" /> },
  ];
  // Foco: 0 e 1 são as automáticas; depois as suas, e por último "Nova coleção".
  const count = 2 + collections.length + 1;
  const [f, setF] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const ids = [...autos.map((a) => a.id), ...collections.map((c) => c.id), "new"];

  useEffect(() => {
    if (f >= 2) listRef.current?.children[f - 2]?.scrollIntoView({ block: "nearest" });
  }, [f]);

  useInput((a: Action) => {
    if (paused) return;
    const move = (n: number) => {
      const c = Math.max(0, Math.min(count - 1, n));
      if (c !== f) sound("move");
      setF(c);
    };
    const COLS = 5;
    if (a === "left") move(f === 2 || (f >= 2 && (f - 2) % COLS === 0) ? f : f - 1);
    else if (a === "right") move(f === 1 || (f >= 2 && (f - 2) % COLS === COLS - 1) ? f : f + 1);
    else if (a === "down") move(f < 2 ? 2 : f + COLS);
    else if (a === "up") move(f < 2 ? f : f - 2 < COLS ? ((f - 2) % COLS < 3 ? 0 : 1) : f - COLS);
    else if (a === "a") {
      sound("ok");
      const id = ids[f];
      if (id === "new") onNew();
      else onOpen(id);
    } else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  return (
    <div className="screen colls">
      <header className="colls-top">
        <Back onClick={onBack} label="Voltar para a biblioteca" />
        <h1>Coleções</h1>
      </header>

      <section className="colls-body">
        <div className="colls-head">
          <h2>Automáticas</h2>
          <span>O Iserlohn monta e atualiza sozinho</span>
        </div>
        <div className="autos">
          {autos.map((c, i) => (
            <button key={c.id} type="button" className={`auto-card${f === i ? " on" : ""}`} onClick={() => onOpen(c.id)}>
              {f === i && <span className="isl-corners" aria-hidden="true" />}
              {c.art}
              <span className="auto-text">
                <span className="auto-name">{c.name}</span>
                <span className="auto-desc">{c.desc}</span>
                <span className="auto-stats">
                  <span>
                    <b>{c.games}</b> jogos
                  </span>
                  <span>
                    <b>{c.systems}</b> {c.systems === 1 ? "sistema" : "sistemas"}
                  </span>
                  <span>
                    <b>{hours(c.ms)}</b> jogadas
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>

        <div className="colls-head mine">
          <h2>Suas coleções</h2>
          <span>{store.loadServer().url ? "Iguais em todos os seus aparelhos" : "Guardadas neste aparelho"}</span>
        </div>
        <div className="mine-grid" ref={listRef}>
          {collections.map((c, n) => {
            const games = collectionGames(c.id, entries, plays, collections);
            const s = stats(games, plays);
            const on = f === n + 2;
            return (
              <button key={c.id} type="button" className={`mine-tile${on ? " on" : ""}`} onClick={() => onOpen(c.id)}>
                <span className="mosaic">
                  {on && <span className="isl-corners" aria-hidden="true" />}
                  {games
                    .filter((g) => g.media.cover)
                    .slice(0, 4)
                    .map((g) => (
                      <span key={g.path} className="mosaic-cell">
                        <Thumb path={g.media.cover!} width={160} alt="" />
                      </span>
                    ))}
                </span>
                <span className="mine-name">{c.name}</span>
                <span className="mine-meta">
                  {s.games} {s.games === 1 ? "jogo" : "jogos"}
                  {s.ms >= 3600000 ? ` · ${hours(s.ms)}` : ""}
                </span>
              </button>
            );
          })}
          <button type="button" className={`mine-new${f === count - 1 ? " on" : ""}`} onClick={onNew}>
            {f === count - 1 && <span className="isl-corners" aria-hidden="true" />}
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Nova coleção
          </button>
        </div>
      </section>

      <footer className="hints">
        <span className="hint">
          <Key b="A" primary />
          Abrir
        </span>
        <span className="hint">
          <Key b="B" />
          Voltar
        </span>
      </footer>
    </div>
  );
}

type Sort = "recent" | "name" | "time";
const SORTS: [Sort, string][] = [
  ["recent", "Recentes"],
  ["name", "Nome"],
  ["time", "Mais jogados"],
];

const CollTile = memo(function CollTile({ game: g, n, on, play: p, onPick }: { game: Entry; n: number; on: boolean; play?: store.PlayRecord; onPick: (n: number) => void }) {
  const def = systemById(g.system);
  return (
    <button type="button" className={`coll-tile${on ? " on" : ""}`} onClick={() => onPick(n)} aria-label={titleOf(g)}>
      <span className="coll-cover">
        {on && <span className="isl-corners" aria-hidden="true" />}
        {g.media.cover ? <Thumb path={g.media.cover} width={240} alt="" /> : <span className="tile-name">{titleOf(g)}</span>}
      </span>
      <span className="coll-name">{titleOf(g)}</span>
      <span className="coll-meta">
        {def?.short ?? g.system} · {p && p.totalMs >= 3600000 ? hours(p.totalMs) : p ? store.formatPlaytime(p.totalMs) : "novo"}
      </span>
    </button>
  );
});

/** Tela 12b: os jogos de uma coleção em grade. */
export function CollectionView({
  name,
  editable,
  games,
  plays,
  onGame,
  onAdd,
  onEdit,
  onBack,
  sound,
  paused,
}: {
  name: string;
  editable: boolean;
  games: Entry[];
  plays: Record<string, store.PlayRecord>;
  onGame: (g: Entry) => void;
  onAdd: () => void;
  onEdit: (focused?: Entry) => void;
  onBack: () => void;
  sound: (s: Sound) => void;
  paused: boolean;
}) {
  const [sort, setSort] = useState<Sort>("recent");
  const [f, setF] = useState(0);
  const list = useMemo(() => {
    if (sort === "name") return [...games].sort(byTitle);
    const by = sort === "time" ? "totalMs" : "lastAt";
    return [...games].sort((a, b) => (plays[b.path]?.[by] ?? 0) - (plays[a.path]?.[by] ?? 0));
  }, [games, plays, sort]);
  const i = Math.min(f, Math.max(0, list.length - 1));
  const s = useMemo(() => stats(games, plays), [games, plays]);
  const win = useWindow({ count: list.length, cols: 6, gap: 24, index: i, list: sort });
  const pick = useRef((_: number) => {});
  pick.current = (n) => (n === i ? onGame(list[n]) : setF(n));
  const [onPick] = useState(() => (n: number) => pick.current(n));

  useInput((a: Action) => {
    if (paused) return;
    const COLS = 6;
    const move = (n: number) => {
      if (n < 0 || n >= list.length) return;
      sound("move");
      setF(n);
    };
    if (a === "left" && i % COLS > 0) move(i - 1);
    else if (a === "right" && i % COLS < COLS - 1) move(i + 1);
    else if (a === "up") move(i - COLS);
    else if (a === "down") move(Math.min(list.length - 1, i + COLS) === i ? -1 : Math.min(list.length - 1, i + COLS));
    else if (a === "a" && list[i]) {
      sound("ok");
      onGame(list[i]);
    } else if (a === "y") {
      sound("move");
      setSort(SORTS[(SORTS.findIndex(([id]) => id === sort) + 1) % SORTS.length][0]);
      setF(0);
    } else if (a === "x" && editable) {
      sound("ok");
      onAdd();
    } else if (a === "select" && editable) {
      sound("ok");
      onEdit(list[i]);
    } else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  return (
    <div className="screen coll">
      <header className="colls-top">
        <Back onClick={onBack} label="Voltar para Coleções" />
        <div className="coll-title">
          <span className="crumb">Coleções</span>
          <h1>{name}</h1>
        </div>
        {editable && (
          <div className="coll-btns">
            <button type="button" className="coll-btn" onClick={onAdd}>
              Adicionar jogos
            </button>
            <button type="button" className="coll-btn" onClick={() => onEdit(list[i])}>
              Editar
            </button>
          </div>
        )}
      </header>

      <div className="coll-stats">
        <span>
          <b>{s.games}</b> {s.games === 1 ? "jogo" : "jogos"}
        </span>
        <span>
          <b>{s.systems}</b> {s.systems === 1 ? "sistema" : "sistemas"}
        </span>
        <span>
          <b>{hours(s.ms)}</b> jogadas
        </span>
        <span className="coll-sync">
          <span className="dot" />
          {!editable ? "Montada pelo Iserlohn" : store.loadServer().url ? "Sincronizada" : "Guardada neste aparelho"}
        </span>
        <div className="coll-sorts" role="group" aria-label="Ordenar">
          {SORTS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={sort === id}
              className={sort === id ? "on" : ""}
              onClick={() => {
                setSort(id);
                setF(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {list.length === 0 ? (
        <div className="empty-body">
          <h2>Nenhum jogo aqui ainda</h2>
          <p>{editable ? "Aperte X para escolher os jogos desta coleção." : "Os jogos aparecem aqui sozinhos, conforme você joga."}</p>
        </div>
      ) : (
        <section className="coll-grid-wrap" aria-label="Jogos da coleção" ref={win.scroller} onScroll={win.onScroll}>
          <div className="coll-grid" ref={win.grid} style={win.style}>
            {list.slice(win.from, win.to).map((g, k) => (
              <CollTile key={g.path} game={g} n={win.from + k} on={win.from + k === i} play={plays[g.path]} onPick={onPick} />
            ))}
          </div>
        </section>
      )}

      <footer className="hints">
        <span className="hint">
          <Key b="A" primary />
          Abrir
        </span>
        {editable && (
          <span className="hint">
            <Key b="X" />
            Adicionar jogos
          </span>
        )}
        <span className="hint">
          <Key b="Y" />
          Ordenar
        </span>
        {editable && (
          <span className="hint">
            <span className="key">SELECT</span>
            Editar
          </span>
        )}
        <span className="hint">
          <Key b="B" />
          Voltar
        </span>
      </footer>
    </div>
  );
}

/**
 * Escolher os jogos de uma coleção (sem artboard no protótipo): um sistema por vez (L1/R1),
 * ▲▼ anda, A marca ou desmarca, B termina.
 */
export function GamePicker({ name, entries, selected, onToggle, onClose, sound }: { name: string; entries: Entry[]; selected: Set<string>; onToggle: (g: Entry) => void; onClose: () => void; sound: (s: Sound) => void }) {
  const systems = useMemo(() => {
    const has = new Set(entries.map((g) => g.system));
    return SYSTEMS.filter((s) => has.has(s.id));
  }, [entries]);
  const [sys, setSys] = useState(0);
  const [i, setI] = useState(0);
  const cur = systems[Math.min(sys, systems.length - 1)];
  const games = useMemo(() => entries.filter((g) => g.system === cur?.id).sort(byTitle), [entries, cur?.id]);
  const win = useWindow({ count: games.length, cols: 1, gap: 10, index: i, list: cur?.id ?? "" });

  useInput((a: Action) => {
    if (a === "up" || a === "down") {
      const n = Math.max(0, Math.min(games.length - 1, i + (a === "up" ? -1 : 1)));
      if (n !== i) sound("move");
      setI(n);
    } else if (a === "l1" || a === "r1") {
      if (systems.length < 2) return;
      sound("move");
      setSys((sys + (a === "l1" ? -1 : 1) + systems.length) % systems.length);
      setI(0);
    } else if (a === "a" && games[i]) {
      sound("move");
      onToggle(games[i]);
    } else if (a === "b" || a === "x") {
      sound("back");
      onClose();
    }
  });

  return (
    <div className="screen picker">
      <header className="colls-top">
        <Back onClick={onClose} label="Terminar" />
        <div className="coll-title">
          <span className="crumb">Adicionar jogos · {name}</span>
          <h1>{cur?.name ?? "Sem jogos"}</h1>
        </div>
        <span className="picker-count">
          {selected.size} {selected.size === 1 ? "jogo marcado" : "jogos marcados"}
        </span>
      </header>
      <div className="picker-list" ref={win.scroller} onScroll={win.onScroll}>
        <div className="picker-rows" ref={win.grid} style={win.style}>
        {games.slice(win.from, win.to).map((g, k) => {
          const n = win.from + k;
          const on = selected.has(g.path);
          return (
            <button key={g.path} type="button" role="checkbox" aria-checked={on} className={`setup-folder${on ? " checked" : ""}${n === i ? " on" : ""}`} onClick={() => (setI(n), onToggle(g))}>
              <span className="setup-box">
                {on && (
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0f1620" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                )}
              </span>
              <span className="setup-folder-text">
                <span className="setup-folder-path">{titleOf(g)}</span>
                <span className="setup-folder-meta">{[g.meta?.year?.slice(0, 4), g.meta?.genre].filter(Boolean).join(" · ") || g.stem}</span>
              </span>
            </button>
          );
        })}
        </div>
      </div>
      <footer className="hints">
        <span className="hint">
          <span className="key">L1 R1</span>
          Sistema
        </span>
        <span className="hint">
          <Key b="A" primary />
          Marcar
        </span>
        <span className="hint">
          <Key b="B" />
          Pronto
        </span>
      </footer>
    </div>
  );
}

/** Nome de uma coleção nova ou renomeada. A salva, B cancela. */
export function NameEditor({ title, initial, onSave, onCancel, sound }: { title: string; initial: string; onSave: (name: string) => void; onCancel: () => void; sound: (s: Sound) => void }) {
  const [name, setName] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const save = () => name.trim() && onSave(name.trim());
  useInput((a: Action) => {
    if (a === "a") {
      sound("ok");
      save();
    } else if (a === "b") {
      sound("back");
      onCancel();
    }
  });
  return (
    <div className="folder-editor name-editor">
      <span className="menu-title">{title}</span>
      <label>
        Nome
        <input ref={ref} className="setup-input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="RPGs da infância" />
      </label>
      <div className="row">
        <button type="button" className="primary" onClick={save}>
          Salvar
        </button>
        <button type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
