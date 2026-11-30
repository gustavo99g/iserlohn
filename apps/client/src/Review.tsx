// "Jogos para revisar": os jogos em que o "Baixar as artes que faltam" errou ou ficou na dúvida
// (sem capa, ou com arte de uma busca que trouxe outro nome). Daqui a pessoa abre a busca do jogo e
// escolhe o certo na lista de resultados (3d). Sem artboard no protótipo: usa o cabeçalho das
// Conquistas (3b) e as linhas da lista de resultados (3d).
// Controle: ▲▼ escolhe o jogo, A busca, X tira da lista, B volta para as Configurações.
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import type * as store from "./store";
import { systemById } from "./systems";
import { AskState, SOURCES, ScrapeDialog, ScrapeKeys, ScrapeResults } from "./Details";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

export type ReviewEntry<G extends api.Game & { system: string }> = store.ReviewItem & { g: G };

export function Review<G extends api.Game & { system: string }>({
  items,
  titleOf,
  keys,
  scraping,
  onFind,
  onScrape,
  onIgnore,
  onClose,
  sound,
}: {
  items: ReviewEntry<G>[];
  titleOf: (g: G) => string;
  keys: ScrapeKeys;
  /** Caminho do jogo que está baixando agora. */
  scraping: string;
  onFind: (g: G, source: api.ScrapeSource, query: string) => Promise<api.SearchResult>;
  onScrape: (g: G, source: api.ScrapeSource, query: string, pick?: api.Candidate) => Promise<boolean>;
  onIgnore: (g: G) => void;
  onClose: () => void;
  sound: (s: Sound) => void;
}) {
  const [focus, setFocus] = useState(0);
  // Jogos resolvidos nesta visita somem da lista na hora (a lista guardada já foi atualizada).
  const [done, setDone] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<G | null>(null);
  const [ask, setAsk] = useState<AskState>({ src: 0, name: null });
  const [found, setFound] = useState<null | { g: G; source: api.ScrapeSource; query: string; result: api.SearchResult | null; error?: string }>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const list = items.filter((x) => !done.has(x.g.path));
  const cur = list[Math.min(focus, list.length - 1)];

  useEffect(() => rows.current[focus]?.scrollIntoView({ block: "nearest" }), [focus]);

  const finish = (g: G) => setDone((d) => new Set(d).add(g.path));
  const scrape = (g: G, source: api.ScrapeSource, query: string, pick?: api.Candidate) =>
    onScrape(g, source, query, pick).then((ok) => ok && finish(g));

  const search = (g: G, st: AskState) => {
    const source = SOURCES[st.src].id;
    // Aqui a ideia é escolher na lista: sem nome digitado, busca pelo título do jogo.
    const query = st.name?.trim() || titleOf(g);
    setAsk(st);
    setAsking(null);
    if (source === "libretro") return void scrape(g, source, query);
    setFound({ g, source, query, result: null });
    onFind(g, source, query)
      .then((result) => setFound((f) => (f && f.g === g ? { ...f, result } : f)))
      .catch((e) => setFound((f) => (f && f.g === g ? { ...f, result: { candidates: [], errors: [] }, error: String(e) } : f)));
  };

  useInput((a: Action) => {
    if (asking || found) return;
    if (a === "up" || a === "down") {
      const next = Math.max(0, Math.min(list.length - 1, focus + (a === "up" ? -1 : 1)));
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "a" && cur && !scraping) {
      sound("ok");
      setAsk({ src: 0, name: null });
      setAsking(cur.g);
    } else if (a === "x" && cur) {
      sound("back");
      onIgnore(cur.g);
      finish(cur.g);
    } else if (a === "b") {
      sound("back");
      onClose();
    }
  });

  return (
    <div className="screen cheevos review">
      <header className="cheevos-top">
        <button type="button" className="sq solid" onClick={onClose} aria-label="Voltar para as Configurações">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="cheevos-head">
          <span className="crumb">Configurações · Artes</span>
          <h1>Jogos para revisar</h1>
        </div>
        <span className="details-status">
          <span className={`dot ${list.length ? "warn" : "ok"}`} />
          {list.length ? `${list.length} ${list.length > 1 ? "jogos" : "jogo"} para conferir` : "Tudo revisado"}
        </span>
      </header>

      <div className="review-body">
        <p className="cheevos-note">
          O “Baixar as artes que faltam” não achou a capa destes jogos, ou pegou a arte ou a descrição de uma busca pelo nome que trouxe um jogo com outro nome. Escolha o certo na lista de resultados.
        </p>
        <div className="scrape-list review-list">
          {list.length === 0 ? (
            <div className="scrape-empty">
              <strong>Nada para revisar</strong>
              <span>Os jogos aparecem aqui depois do próximo “Baixar as artes que faltam”.</span>
            </div>
          ) : (
            list.map((x, i) => {
              const def = systemById(x.g.system);
              return (
                <button
                  key={x.g.path}
                  ref={(el) => {
                    rows.current[i] = el;
                  }}
                  type="button"
                  className={`scrape-row${focus === i ? " on" : ""}`}
                  onClick={() => {
                    setFocus(i);
                    setAsking(x.g);
                  }}
                >
                  {x.g.media.cover ? <img src={api.fileUrl(x.g.media.cover)} alt="" loading="lazy" /> : <span className="scrape-nothumb" aria-hidden="true" />}
                  <span className="scrape-row-text">
                    <span className="n">{titleOf(x.g)}</span>
                    <span className="m">{[def?.short, x.note].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className={`badge${x.why === "missed" ? "" : " ok"}`}>{scraping === x.g.path ? "Baixando…" : x.why === "missed" ? "Sem capa" : "Conferir"}</span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <footer className="hints details-hints">
        <span className="hint">
          <span className="key round">▲</span>
          <span className="key round">▼</span>
          Jogo
        </span>
        <span className="hint">
          <span className="key round primary">A</span>
          Buscar
        </span>
        <span className="hint">
          <span className="key round">X</span>
          Está certo, tirar da lista
        </span>
        <span className="hint">
          <span className="key round">B</span>
          Voltar
        </span>
      </footer>

      {asking && (
        <ScrapeDialog
          title={titleOf(asking)}
          stem={asking.stem}
          keys={keys}
          initial={ask}
          sound={sound}
          onCancel={() => setAsking(null)}
          onSearch={(st) => search(asking, st)}
        />
      )}
      {found && (
        <ScrapeResults
          title={titleOf(found.g)}
          query={found.query}
          source={found.source}
          result={found.result}
          error={found.error}
          sound={sound}
          onBack={() => {
            setAsking(found.g);
            setFound(null);
          }}
          onPick={(c) => {
            const { g, source, query } = found;
            setFound(null);
            void scrape(g, source, query, c);
          }}
        />
      )}
    </div>
  );
}
