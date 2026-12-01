// "Capas": todas as capas que as fontes têm para o jogo, numa grade, para escolher a que fica.
// Sem artboard no protótipo: cabeçalho, cartão lateral e nota da tela Conquistas (3b), e capas
// no formato da grade de jogos (2b).
// Controle: direcional percorre a grade, A usa a capa, B volta para os Detalhes.
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { SystemDef } from "./systems";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

const COLS = 5;
const SOURCE: Record<string, string> = {
  retroachievements: "RetroAchievements",
  libretro: "libretro",
  igdb: "IGDB",
  steamgriddb: "SteamGridDB",
};

export function Covers({
  title,
  def,
  current,
  data,
  error,
  saving,
  onPick,
  onBack,
  sound,
}: {
  title: string;
  def: SystemDef;
  /** Caminho da capa de agora, se houver. */
  current?: string | null;
  /** `undefined` enquanto busca. */
  data?: api.CoverOptions;
  error?: string;
  /** URL da capa que está sendo baixada. */
  saving: string;
  onPick: (c: api.CoverOption) => void;
  onBack: () => void;
  sound: (s: Sound) => void;
}) {
  const [focus, setFocus] = useState(0);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const list = data?.options ?? [];
  // Capa que não carrega (link quebrado na fonte) some da grade.
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const shown = list.filter((c) => !broken.has(c.url));

  useEffect(() => {
    cells.current[focus]?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  useEffect(() => {
    if (focus > 0 && focus >= shown.length) setFocus(Math.max(0, shown.length - 1));
  }, [shown.length, focus]);

  useInput((a: Action) => {
    if (a === "b") {
      sound("back");
      onBack();
      return;
    }
    if (!shown.length || saving) return;
    const step = a === "left" ? -1 : a === "right" ? 1 : a === "up" ? -COLS : a === "down" ? COLS : 0;
    if (step) {
      const next = Math.max(0, Math.min(shown.length - 1, focus + step));
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "a" && shown[focus]) {
      sound("ok");
      onPick(shown[focus]);
    }
  });

  const sources = [...new Set(list.map((c) => SOURCE[c.source] ?? c.source))];
  const why = error ?? data?.errors[0];

  return (
    <div className="screen cheevos covers">
      <header className="cheevos-top">
        <button type="button" className="sq solid" onClick={onBack} aria-label="Voltar para os detalhes">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="cheevos-head">
          <span className="crumb">
            {title} · {def.short}
          </span>
          <h1>Capas</h1>
        </div>
        <span className="details-status">
          <span className={`dot ${data ? "ok" : ""}`} />
          {!data ? (error ? "As fontes não responderam" : "Buscando nas fontes…") : `${shown.length} ${shown.length === 1 ? "capa" : "capas"}${sources.length ? ` · ${sources.join(", ")}` : ""}`}
        </span>
      </header>

      <div className="cheevos-body covers-body">
        <aside className="cheevos-side">
          <div className="cheevos-card covers-current">
            <span className="cheevos-label">Capa atual</span>
            {current ? <img src={api.fileUrl(current)} alt={`Capa atual de ${title}`} style={{ aspectRatio: `${def.coverRatio ?? 0.7}` }} /> : <span className="covers-none">Sem capa</span>}
          </div>
          <div className="cheevos-note">A capa escolhida é baixada e troca a atual, só neste aparelho. O jogo passa a ter o nome que está embaixo dela (o do libretro é o nome do arquivo e não muda nada).</div>
        </aside>

        <section className="covers-main" aria-label="Capas para escolher">
          {data === undefined && !error ? (
            <div className="cheevos-empty">Buscando as capas no RetroAchievements, libretro, IGDB e SteamGridDB…</div>
          ) : shown.length === 0 ? (
            <div className="cheevos-empty">{why ? `Não deu para buscar: ${why}` : "Nenhuma fonte tem capa deste jogo. Tente o Baixar artes com outro nome."}</div>
          ) : (
            <div className="covers-grid" style={{ ["--ratio" as string]: `${def.coverRatio ?? 0.7}` }}>
              {shown.map((c, i) => (
                <button
                  key={c.url}
                  ref={(el) => {
                    cells.current[i] = el;
                  }}
                  type="button"
                  className={`covers-cell${focus === i ? " on" : ""}`}
                  onClick={() => !saving && onPick(c)}
                  onMouseEnter={() => setFocus(i)}
                >
                  <span className="covers-img">
                    <img src={c.thumb ?? c.url} alt="" loading="lazy" onError={() => setBroken((b) => new Set(b).add(c.url))} />
                    {saving === c.url && <span className="covers-saving">Baixando…</span>}
                  </span>
                  <span className="covers-src">{SOURCE[c.source] ?? c.source}</span>
                  <span className="covers-label">{c.label}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      <footer className="hints details-hints">
        {shown.length > 0 && (
          <>
            <span className="hint">
              <span className="key">✥</span>
              Capa
            </span>
            <span className="hint">
              <span className="key round primary">A</span>
              Usar esta
            </span>
          </>
        )}
        <span className="hint">
          <span className="key">B</span>
          Voltar
        </span>
      </footer>
    </div>
  );
}
