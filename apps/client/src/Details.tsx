// "3. Detalhes do jogo" no visual do protótipo (artboard Jogo): fanart à direita, capa e print,
// tempo e sessões, ações e as abas de saves. Com o servidor (0.5), cada arquivo diz se está na
// nuvem e "Ver histórico" abre a tela 13; sem ele, tudo aparece como "Só neste aparelho".
// O botão Conquistas abre a tela 3b (RetroAchievements).
// Controle: ◀▶ escolhe a ação, A confirma, L1/R1 troca a aba, X favorita, Y histórico, B volta.
import { Backdrop } from "./Backdrop";
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import * as store from "./store";
import { EmuPrefs, SystemDef, launcherFor, optionsFor } from "./systems";
import { SaveItem, coreName } from "./Play";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";
import { Covers } from "./Covers";
import { Cheevos, RA_SYSTEMS } from "./Cheevos";

type Tab = "saves" | "states";

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
const when = (at: number) => {
  const d = store.formatWhen(at);
  const c = store.formatClock(at);
  if (d === "hoje") return `Hoje ${c}`;
  if (d === "ontem") return `Ontem ${c}`;
  return `${new Date(at).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "")} ${c}`;
};
const slotOf = (p: string) => {
  const m = p.match(/\.state(\d*|\.auto)$/);
  return !m ? "Save state" : m[1] === ".auto" ? "Auto" : `Slot ${m[1] || "0"}`;
};

export function Details({
  game,
  title,
  def,
  play,
  emu,
  fav,
  paused,
  videoSound = false,
  onPlay,
  onCore,
  onExtras,
  onScrape,
  onFind,
  onCoverOptions,
  onSetCover,
  scrapeKeys,
  ra,
  scraping,
  onFav,
  onBack,
  cloud,
  onHistory,
  sound,
}: {
  game: api.Game;
  title: string;
  def: SystemDef;
  /** Hashes dos saves e states que estão no servidor (os em uso), para o selo de cada arquivo. */
  cloud?: Set<string> | null;
  /** Abre o histórico de saves (tela 13); só com o servidor configurado. */
  onHistory?: () => void;
  play?: store.PlayRecord;
  /** Escolhas de emulador (por sistema e por jogo). */
  emu: EmuPrefs;
  fav: boolean;
  paused: boolean;
  /** Vídeo de prévia com som (Configurações). */
  videoSound?: boolean;
  onPlay: () => void;
  onCore: () => void;
  onExtras: () => void;
  /** Baixa de novo as artes só deste jogo (troca as que vieram erradas), na fonte e com o nome escolhidos. */
  onScrape: (source: api.ScrapeSource, query: string, pick?: api.Candidate) => void;
  /** Busca por nome, para a lista de resultados. */
  onFind: (source: api.ScrapeSource, query: string) => Promise<api.SearchResult>;
  /** As capas que as fontes têm para o jogo (tela Capas). */
  onCoverOptions: () => Promise<api.CoverOptions>;
  /** Baixa a capa escolhida e troca a do jogo (e o nome, pelo dessa fonte). */
  onSetCover: (c: api.CoverOption) => Promise<boolean>;
  /** Quais fontes com conta/chave estão configuradas. */
  scrapeKeys: ScrapeKeys;
  /** Chave e usuário do RetroAchievements, para as conquistas. */
  ra: { key: string; user: string };
  scraping: boolean;
  onFav: () => void;
  onBack: () => void;
  sound: (s: Sound) => void;
}) {
  const [tab, setTab] = useState<Tab>("saves");
  const [files, setFiles] = useState<api.GameSaves | null>(null);
  const [focus, setFocus] = useState(0);
  const [asking, setAsking] = useState(false);
  // Conquistas: undefined enquanto carrega, null quando o jogo não está no RetroAchievements.
  const raOn = !!ra.key && RA_SYSTEMS.has(def.id);
  const [cheevos, setCheevos] = useState<api.Cheevos | null | undefined>(undefined);
  const [cheevoErr, setCheevoErr] = useState("");
  const [showCheevos, setShowCheevos] = useState(false);
  const [covers, setCovers] = useState<{ data?: api.CoverOptions; error?: string; saving: string } | null>(null);
  const openCovers = () => {
    setCovers({ saving: "" });
    onCoverOptions()
      .then((data) => setCovers((c) => c && { ...c, data }))
      .catch((e) => setCovers((c) => c && { ...c, error: String(e) }));
  };
  const pickCover = async (c: api.CoverOption) => {
    if (covers?.saving) return;
    setCovers((x) => x && { ...x, saving: c.url });
    const ok = await onSetCover(c);
    setCovers((x) => (ok ? null : x && { ...x, saving: "" }));
  };
  // O que a pessoa escolheu na janela, para voltar a ela com B na lista de resultados.
  const [ask, setAsk] = useState<AskState>({ src: 0, name: null });
  const [found, setFound] = useState<null | { source: api.ScrapeSource; query: string; result: api.SearchResult | null; error?: string }>(null);
  const search = (st: AskState) => {
    const source = SOURCES[st.src].id;
    const query = st.name === null ? "" : st.name.trim();
    setAsk(st);
    setAsking(false);
    // libretro só aceita o nome exato; sem nome digitado, o automático e o RetroAchievements procuram pelo arquivo da ROM.
    if (source === "libretro" || (st.name === null && source !== "steamgriddb" && source !== "igdb")) return onScrape(source, query);
    setFound({ source, query, result: null });
    onFind(source, query)
      .then((result) => {
        if (result.candidates.length === 1) {
          setFound(null);
          onScrape(source, query, result.candidates[0]);
        } else setFound({ source, query, result });
      })
      .catch((e) => setFound({ source, query, result: { candidates: [], errors: [] }, error: String(e) }));
  };

  // Cada emulador guarda os saves de um jeito: o Rust procura conforme o que abre o jogo.
  const emuId = (() => {
    const x = launcherFor(def, emu, game.path);
    return x.kind === "app" ? x.app.id : "retroarch";
  })();
  useEffect(() => {
    setFiles(null);
    let dead = false;
    api
      .gameSaves(game.path, emuId, [title, game.stem, ...(game.discs ?? []).map((d) => d.split("/").pop() ?? d)], store.serialsOf(game.path), undefined, game.discs ?? undefined)
      .then((f) => !dead && setFiles(f))
      .catch(() => !dead && setFiles({ saves: [], states: [] }));
    return () => {
      dead = true;
    };
  }, [game.path, game.stem, game.discs, emuId, title]);

  useEffect(() => {
    if (!raOn) return;
    let dead = false;
    setCheevos(undefined);
    setCheevoErr("");
    api
      .raProgress(ra.key, ra.user, def.id, game.path, `${game.stem}\n${title}`)
      .then((c) => !dead && setCheevos(c && c.total > 0 ? c : null))
      .catch((e) => {
        if (dead) return;
        setCheevos(undefined);
        setCheevoErr(String(e));
      });
    return () => {
      dead = true;
    };
    // `game` muda depois de um scrape: escolher o jogo do RetroAchievements na busca refaz as conquistas.
  }, [game, game.path, game.stem, def.id, raOn, ra.key, ra.user]);

  const l = launcherFor(def, emu, game.path);
  const soon = l.kind === "soon";
  const canSwap = optionsFor(def).length > 1;
  const extras = game.media.extras.length;
  const actions: { label: string; act: () => void; hint: string; count?: string | number }[] = [{ label: soon ? "Em breve" : "Jogar", act: onPlay, hint: "Jogar" }];
  if (canSwap) actions.push({ label: "Trocar emulador", act: onCore, hint: "Trocar" });
  if (raOn && cheevos !== null)
    actions.push({
      label: "Conquistas",
      act: () => setShowCheevos(true),
      hint: "Abrir",
      count: cheevos ? `${cheevos.earned}/${cheevos.total}` : cheevoErr ? "—" : "…",
    });
  if (extras) actions.push({ label: `Extras`, act: onExtras, hint: "Abrir", count: extras });
  actions.push({ label: "Capas", act: openCovers, hint: "Ver capas" });
  actions.push({ label: scraping ? "Baixando…" : "Baixar artes", act: () => !scraping && setAsking(true), hint: "Baixar" });

  useInput((a: Action) => {
    if (paused || asking || found || showCheevos || covers) return;
    if (a === "left" || a === "right") {
      const next = Math.max(0, Math.min(actions.length - 1, focus + (a === "left" ? -1 : 1)));
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "a") actions[Math.min(focus, actions.length - 1)].act();
    else if (a === "l1" || a === "r1") {
      const next: Tab = a === "l1" ? "saves" : "states";
      if (next !== tab) sound("move");
      setTab(next);
    } else if (a === "x") onFav();
    else if (a === "y" && onHistory) {
      sound("ok");
      onHistory();
    } else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  const meta = game.meta ?? undefined;
  const bg = game.media.fanart ?? game.media.screenshot ?? game.media.titlescreen;
  const shot = game.media.screenshot ?? game.media.titlescreen;
  const emulator = l.kind === "retroarch" ? `no RetroArch com o núcleo ${coreName(l.core)}` : l.kind === "app" ? `no ${l.app.name}` : `pelo ${l.emulator} (ainda não abre pelo Iserlohn)`;
  const romShown = game.path.replace(/^\/storage\/[^/]+\//, "/");

  const list = files ? (tab === "saves" ? files.saves : files.states) : null;
  const emuName = l.kind === "app" ? l.app.name : "RetroArch";
  const fileName = (p: string) => p.split("/").pop() ?? p;
  const cardName = (p: string) => {
    const f = fileName(p);
    const duck = f.match(/^(.*)_(\d+)\.mcd$/i);
    if (duck) return duck[1].toLowerCase() === "shared_card" ? `Cartão compartilhado ${duck[2]}` : `Cartão de memória ${duck[2]}`;
    const ps2 = f.match(/^Mcd0*(\d+)\.ps2$/i);
    return ps2 ? `Cartão de memória ${ps2[1]} (de todos os jogos)` : f;
  };
  // O que dizer quando não acha nada, por emulador.
  const EMPTY: Record<string, { saves: [string, string]; states: [string, string]; where: string }> = {
    retroarch: { saves: ["Nenhum save ainda", "O save aparece aqui depois que você salvar no jogo"], states: ["Nenhum save state ainda", "Os states do RetroArch aparecem aqui (menu do RetroArch, Salvar state)"], where: "RetroArch/saves e RetroArch/states" },
    duckstation: { saves: ["Nenhum cartão de memória achado", "O DuckStation guarda os cartões em Android/data, que o Android esconde dos outros apps"], states: ["Nenhum save state achado", "O DuckStation guarda os states em Android/data, que o Android esconde dos outros apps"], where: "Cartões de memória do DuckStation" },
    ppsspp: { saves: ["Nenhum save do PPSSPP ainda", "Aparece aqui depois que você salvar no jogo (PSP/SAVEDATA)"], states: ["Nenhum save state ainda", "Os states do PPSSPP aparecem depois do primeiro save do jogo: ele usa o código do jogo, que vem do save"], where: "PSP/SAVEDATA e PSP/PPSSPP_STATE" },
    armsx2: { saves: ["Nenhum cartão de memória achado", "O cartão do ARMSX2 é um só para todos os jogos, em memcards. Se a pasta dele está em Android/data, o Android esconde"], states: ["Nenhum save state achado", "Os states do ARMSX2 usam o código do disco: aparecem aqui depois da primeira sessão em que você salvar um"], where: "Cartões de memória do ARMSX2" },
    nethersx2: { saves: ["Nenhum cartão de memória achado", "O cartão do NetherSX2 é um só para todos os jogos, em memcards. Se a pasta dele está em Android/data, o Android esconde"], states: ["Nenhum save state achado", "Os states do NetherSX2 usam o código do disco: aparecem aqui depois da primeira sessão em que você salvar um"], where: "Cartões de memória do NetherSX2" },
  };
  const empty = EMPTY[emuId] ?? {
    saves: [`Saves do ${emuName}`, `Ainda não aparecem aqui: ficam na pasta do ${emuName}, que costuma estar em Android/data, escondida dos outros apps`],
    states: [`Save states do ${emuName}`, `Ainda não aparecem aqui: ficam na pasta do ${emuName}`],
    where: `Pasta do ${emuName}`,
  };
  const labelOf = (p: string) => files?.labels?.[p];
  const rows =
    list === null
      ? [{ name: "Procurando…", meta: empty.where }]
      : list.length === 0
        ? [{ name: empty[tab === "saves" ? "saves" : "states"][0], meta: empty[tab === "saves" ? "saves" : "states"][1] }]
        : list.slice(0, 4).map((f) => ({
            name: labelOf(f.path) ?? (tab === "saves" ? cardName(f.path) : slotOf(f.path)),
            meta: `${tab === "saves" ? "Salvo " + when(f.modified_ms).toLowerCase() : when(f.modified_ms)} neste aparelho · ${kb(f.size)}`,
            badge: cloud?.has(f.sha1) ? "Na nuvem e aqui" : "Só neste aparelho",
            ok: !!cloud?.has(f.sha1),
          }));

  return (
    <div className="screen details">
      <Backdrop path={bg} className="details-bg" />
      <div className="details-shade" aria-hidden="true" />

      <header className="details-top">
        <button type="button" className="sq solid" onClick={onBack} aria-label="Voltar para a biblioteca">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <span className="crumb">Biblioteca / {def.short}</span>
        <span className="details-status">
          <span className="dot" />
          Saves neste aparelho
        </span>
      </header>

      <div className="details-body">
        <div className="details-left">
          {game.media.cover ? (
            <img className="details-cover" src={api.fileUrl(game.media.cover)} alt={`Capa de ${title}`} />
          ) : (
            <div className="details-cover blank" style={{ aspectRatio: String(def.coverRatio) }}>
              <span>{title}</span>
            </div>
          )}
          {game.media.video && !paused ? (
            // O vídeo de prévia continua aqui (a grade atrás para o dela), no lugar do print.
            <video key={game.media.video} className="details-shot" src={api.fileUrl(game.media.video)} poster={shot ? api.fileUrl(shot) : undefined} autoPlay loop muted={!videoSound} playsInline aria-label={`Vídeo de ${title}`} />
          ) : (
            shot && <img className="details-shot" src={api.fileUrl(shot)} alt={`Tela de ${title}`} />
          )}
          <div className="details-stats">
            <div className="stat-card small">
              <span className="k">Tempo total</span>
              <span className="v">{play ? store.formatDuration(play.totalMs) : "0 min"}</span>
            </div>
            <div className="stat-card small">
              <span className="k">Sessões</span>
              <span className="v">{play?.sessions ?? 0}</span>
            </div>
          </div>
        </div>

        <div className="details-main">
          <span className="eyebrow">
            {fav && "★ Favorito · "}
            {[def.short, meta?.year?.slice(0, 4), meta?.genre].filter(Boolean).join(" · ")}
          </span>
          <h1 className="details-title">{title}</h1>
          <p className="details-sub">
            Abre {emulator} · ROM em {romShown}
          </p>

          <div className={`details-actions${actions.length >= 6 ? " tight" : ""}`}>
            {actions.map((x, i) => (
              <button
                key={x.label}
                type="button"
                className={`btn-big${i === 0 && !soon ? " primary" : ""}${focus === i ? " on" : ""}`}
                onClick={x.act}
              >
                {focus === i && <span className="isl-corners" aria-hidden="true" />}
                {i === 0 && !soon && (
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M7 4.5v15l12-7.5z" />
                  </svg>
                )}
                {x.label}
                {x.count !== undefined && <span className="count">{x.count}</span>}
              </button>
            ))}
          </div>

          <div className="details-tabs">
            {(["saves", "states"] as Tab[]).map((t) => (
              <button key={t} type="button" className={`details-tab${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>
                {t === "saves" ? "Saves do jogo" : "Save states"}
              </button>
            ))}
            {onHistory && (
              <button type="button" className="details-history" onClick={onHistory}>
                <span className="key round">Y</span>Ver histórico
              </button>
            )}
          </div>

          <div className="details-rows">
            {rows.map((r) => (
              <SaveItem key={r.name + r.meta} name={r.name} path={r.meta} badge={"badge" in r ? r.badge : undefined} ok={"ok" in r ? r.ok : undefined} />
            ))}
          </div>
        </div>
      </div>

      {asking && (
        <ScrapeDialog title={title} stem={game.stem} keys={scrapeKeys} initial={ask} sound={sound} onCancel={() => setAsking(false)} onSearch={search} />
      )}
      {found && (
        <ScrapeResults
          title={title}
          query={found.query || title}
          source={found.source}
          result={found.result}
          error={found.error}
          sound={sound}
          onBack={() => {
            setFound(null);
            setAsking(true);
          }}
          onPick={(c) => {
            setFound(null);
            onScrape(found.source, found.query, c);
          }}
        />
      )}

      {covers && (
        <div className="overlay-screen">
          <Covers
            title={title}
            def={def}
            current={game.media.cover}
            data={covers.data}
            error={covers.error}
            saving={covers.saving}
            sound={sound}
            onPick={pickCover}
            onBack={() => setCovers(null)}
          />
        </div>
      )}

      {showCheevos && (
        <div className="overlay-screen">
          <Cheevos
            title={title}
            def={def}
            emulator={l.kind === "soon" ? l.emulator : l.app.name}
            data={cheevos}
            error={cheevoErr}
            sound={sound}
            onBack={() => setShowCheevos(false)}
          />
        </div>
      )}

      <footer className="hints details-hints">
        <span className="hint">
          <span className="key round primary">A</span>
          {actions[Math.min(focus, actions.length - 1)].hint}
        </span>
        <span className="hint">
          <span className="key round">L1</span>
          <span className="key round">R1</span>
          Saves / Save states
        </span>
        <span className="hint">
          <span className="key round">X</span>
          {fav ? "Tirar dos favoritos" : "Favoritar"}
        </span>
        <span className="hint">
          <span className="key round">B</span>
          Voltar
        </span>
      </footer>
    </div>
  );
}

export type AskState = { src: number; name: string | null };
export type ScrapeKeys = { sgdb: boolean; ra: boolean; igdb: boolean };

export const SOURCES: { id: api.ScrapeSource; label: string; note: string }[] = [
  { id: "", label: "Automático", note: "Tenta RetroAchievements, libretro, IGDB e SteamGridDB, nessa ordem, até achar cada arte." },
  { id: "retroachievements", label: "RetroAchievements", note: "Capa, tela de título e print. Sem mudar o nome, acha o jogo exato pelo arquivo da ROM (cartuchos) ou pelo nome." },
  { id: "libretro", label: "libretro", note: "Capa, print e tela de título. O nome precisa estar no padrão No-Intro/Redump, com a região." },
  { id: "igdb", label: "IGDB", note: "Capa, print e arte para o fundo. Busca pelo nome; bom para os jogos que as outras não têm." },
  { id: "steamgriddb", label: "SteamGridDB", note: "Capa, fanart e logo, feitas pela comunidade. Busca pelo título." },
];

/** Antes de baixar as artes de um jogo: escolhe a fonte e o nome a buscar. Sem artboard no protótipo; usa o modal das Configurações. */
export function ScrapeDialog({
  title,
  stem,
  keys,
  initial,
  onSearch,
  onCancel,
  sound,
}: {
  title: string;
  stem: string;
  keys: ScrapeKeys;
  initial: AskState;
  onSearch: (state: AskState) => void;
  onCancel: () => void;
  sound: (s: Sound) => void;
}) {
  const ok = (id: api.ScrapeSource) => (id === "steamgriddb" ? keys.sgdb : id === "retroachievements" ? keys.ra : id === "igdb" ? keys.igdb : true);
  const [src, setSrc] = useState(initial.src);
  const [name, setName] = useState<string | null>(initial.name); // null: a pessoa não mexeu no nome
  const [row, setRow] = useState(0); // 0 fonte, 1 nome, 2 botões
  const [btn, setBtn] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const source = SOURCES[src].id;
  const shown = name ?? (source === "libretro" ? stem : title);

  useEffect(() => {
    if (row === 1) input.current?.focus();
    else input.current?.blur();
  }, [row]);

  const search = () => {
    sound("ok");
    onSearch({ src, name: name === null || name.trim() === "" ? null : name });
  };
  const cancel = () => {
    sound("back");
    onCancel();
  };

  useInput((a: Action) => {
    if (a === "up" || a === "down") {
      const next = Math.max(0, Math.min(2, row + (a === "up" ? -1 : 1)));
      if (next !== row) sound("move");
      setRow(next);
    } else if (a === "left" || a === "right") {
      const d = a === "left" ? -1 : 1;
      if (row === 0) {
        let i = src + d;
        while (i >= 0 && i < SOURCES.length && !ok(SOURCES[i].id)) i += d;
        if (i >= 0 && i < SOURCES.length) {
          sound("move");
          setSrc(i);
        }
      } else if (row === 2) {
        const next = Math.max(0, Math.min(1, btn + d));
        if (next !== btn) sound("move");
        setBtn(next);
      }
    } else if (a === "a") {
      if (row === 2 && btn === 1) cancel();
      else search();
    } else if (a === "b") cancel();
  });

  const missing = [!keys.ra && "RetroAchievements", !keys.igdb && "IGDB", !keys.sgdb && "SteamGridDB"].filter(Boolean) as string[];

  return (
    <>
      <div className="scrape-shade" aria-hidden="true" onClick={cancel} />
      <div className="folder-editor scrape-dialog" role="dialog" aria-label="Baixar artes">
        <span className="menu-title">Baixar artes</span>
        <span className="scrape-game">{title}</span>

        <div className="scrape-field">
          <span className="scrape-label">Fonte</span>
          <div className="setup-chips">
            {SOURCES.map((x, i) => (
              <button
                key={x.label}
                type="button"
                disabled={!ok(x.id)}
                className={`setup-chip${src === i ? " picked" : ""}${row === 0 && src === i ? " on" : ""}`}
                onClick={() => {
                  setSrc(i);
                  setRow(0);
                }}
              >
                {x.label}
              </button>
            ))}
          </div>
          <span className="scrape-note">{SOURCES[src].note}</span>
          {missing.length > 0 && <span className="scrape-note dim">Para usar {missing.length > 1 ? missing.slice(0, -1).join(", ") + " e " + missing[missing.length - 1] : missing[0]}, coloque a chave em Configurações, Artes.</span>}
        </div>

        <label className="scrape-field">
          <span className="scrape-label">Nome para buscar</span>
          <input
            ref={input}
            className={`setup-input scrape-input${row === 1 ? " on" : ""}`}
            value={shown}
            onChange={(e) => setName(e.target.value)}
            onFocus={() => setRow(1)}
            onKeyDown={(e) => {
              if (e.key === "Enter") search();
              else if (e.key === "Escape") cancel();
            }}
            spellCheck={false}
          />
          <span className="scrape-note">
            {name === null ? "Este é o nome do jogo. Mude se a busca trouxer o jogo errado ou não achar nada." : "Vai buscar exatamente este nome."}
          </span>
        </label>

        <div className="row">
          <button type="button" className={`primary${row === 2 && btn === 0 ? " on" : ""}`} onClick={search}>
            Buscar e baixar
          </button>
          <button type="button" className={row === 2 && btn === 1 ? "on" : ""} onClick={cancel}>
            Cancelar
          </button>
        </div>

        <div className="scrape-hints">
          <span className="hint"><span className="key round">▲</span><span className="key round">▼</span>Campo</span>
          <span className="hint"><span className="key round">◀</span><span className="key round">▶</span>Fonte</span>
          <span className="hint"><span className="key round primary">A</span>Buscar</span>
          <span className="hint"><span className="key round">B</span>Cancelar</span>
        </div>
      </div>
    </>
  );
}

const SOURCE_NAME: Record<string, string> = { retroachievements: "RetroAchievements", igdb: "IGDB", steamgriddb: "SteamGridDB" };

/** Resultados da busca por nome: a pessoa escolhe o jogo certo antes de baixar. Sem artboard no app; protótipo 3d. */
export function ScrapeResults({
  title,
  query,
  source,
  result,
  error,
  onPick,
  onBack,
  sound,
}: {
  title: string;
  query: string;
  source: api.ScrapeSource;
  result: api.SearchResult | null;
  error?: string;
  onPick: (c: api.Candidate) => void;
  onBack: () => void;
  sound: (s: Sound) => void;
}) {
  const [focus, setFocus] = useState(0);
  const list = result?.candidates ?? [];
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    rowRefs.current[focus]?.scrollIntoView({ block: "nearest" });
  }, [focus]);

  useInput((a: Action) => {
    if (a === "up" || a === "down") {
      const next = Math.max(0, Math.min(list.length - 1, focus + (a === "up" ? -1 : 1)));
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "a" && list[focus]) {
      sound("ok");
      onPick(list[focus]);
    } else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  const from = source ? SOURCE_NAME[source] : list[0] ? SOURCE_NAME[list[0].source] : "todas as fontes";
  const why = error ?? result?.errors[0];

  return (
    <>
      <div className="scrape-shade" aria-hidden="true" onClick={onBack} />
      <div className="folder-editor scrape-dialog scrape-results" role="dialog" aria-label="Escolha o jogo">
        <span className="menu-title">Escolha o jogo</span>
        <span className="scrape-game">
          {title} · busca por “{query}” no {from}
        </span>

        <div className="scrape-list">
          {result === null ? (
            <div className="scrape-empty">Buscando…</div>
          ) : list.length === 0 ? (
            <div className="scrape-empty">
              <strong>Nada encontrado</strong>
              <span>{why ? `Não deu para buscar: ${why}` : "Volte, mude o nome ou a fonte e busque de novo."}</span>
            </div>
          ) : (
            list.map((c, i) => (
              <button
                key={c.source + c.id}
                ref={(el) => {
                  rowRefs.current[i] = el;
                }}
                type="button"
                className={`scrape-row${focus === i ? " on" : ""}`}
                onClick={() => onPick(c)}
                onMouseEnter={() => setFocus(i)}
              >
                {c.thumb ? <img src={c.thumb} alt="" loading="lazy" /> : <span className="scrape-nothumb" aria-hidden="true" />}
                <span className="scrape-row-text">
                  <span className="n">{c.name}</span>
                  <span className="m">{[c.year, c.platform, SOURCE_NAME[c.source]].filter(Boolean).join(" · ")}</span>
                </span>
                {c.medias.length > 0 && <span className="scrape-count">{c.medias.length} {c.medias.length > 1 ? "artes" : "arte"}</span>}
              </button>
            ))
          )}
        </div>

        <div className="scrape-hints">
          {list.length > 0 && (
            <>
              <span className="hint"><span className="key round">▲</span><span className="key round">▼</span>Resultado</span>
              <span className="hint"><span className="key round primary">A</span>Baixar deste</span>
            </>
          )}
          <span className="hint"><span className="key round">B</span>Mudar a busca</span>
        </div>
      </div>
    </>
  );
}
