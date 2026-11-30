// "3b. Conquistas do jogo" no visual do protótipo (artboard Conquistas): progresso à esquerda,
// filtros e a lista de conquistas do RetroAchievements à direita. O app só mostra o progresso;
// quem confere e desbloqueia é o RetroAchievements, dentro do emulador.
// Controle: L1/R1 troca o filtro, ▲▼ percorre a lista, B volta ao jogo.
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { SystemDef } from "./systems";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

/** Sistemas com conquistas no RetroAchievements (os mesmos de `ra_console` no Rust). */
export const RA_SYSTEMS = new Set(["gb", "snes", "gba", "segacd", "psx", "gc", "ps2", "saturn", "dreamcast", "psp", "wonderswancolor"]);

type Filter = "all" | "got" | "left";
const FILTERS: Filter[] = ["all", "got", "left"];

const day = (s: string) => new Date(api.raDate(s)).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(" de ", " ").replace(".", "");
const int = (n: number) => n.toLocaleString("pt-BR");

export function Cheevos({
  title,
  def,
  emulator,
  data,
  error,
  onBack,
  sound,
}: {
  title: string;
  def: SystemDef;
  /** Onde as conquistas são conferidas (RetroArch, DuckStation...). */
  emulator: string;
  /** `undefined` enquanto carrega. */
  data?: api.Cheevos | null;
  error?: string;
  onBack: () => void;
  sound: (s: Sound) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [focus, setFocus] = useState(0);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const all = data?.list ?? [];
  const got = all.filter((c) => c.earnedAt);
  const shown = filter === "all" ? all : filter === "got" ? got : all.filter((c) => !c.earnedAt);

  useEffect(() => {
    rows.current[focus]?.scrollIntoView({ block: "nearest" });
  }, [focus, filter]);

  useInput((a: Action) => {
    if (a === "l1" || a === "r1") {
      const i = (FILTERS.indexOf(filter) + (a === "l1" ? -1 : 1) + FILTERS.length) % FILTERS.length;
      sound("move");
      setFilter(FILTERS[i]);
      setFocus(0);
    } else if (a === "up" || a === "down") {
      const next = Math.max(0, Math.min(shown.length - 1, focus + (a === "up" ? -1 : 1)));
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "b" || a === "a") {
      sound("back");
      onBack();
    }
  });

  const total = data?.total ?? 0;
  const pct = total ? Math.round((got.length / total) * 100) : 0;
  const last = [...got].sort((a, b) => api.raDate(b.earnedAt!) - api.raDate(a.earnedAt!))[0];
  const status = !data
    ? { dot: "", text: error ? "RetroAchievements sem resposta" : "Lendo o RetroAchievements…" }
    : data.offline
      ? { dot: "warn", text: "Sem conexão · última leitura guardada" }
      : !data.user
        ? { dot: "", text: "Sem usuário · coloque em Configurações, Artes" }
        : { dot: "ok", text: `RetroAchievements conectado · ${data.user}${data.earnedHardcore > 0 ? " · modo hardcore" : ""}` };
  const tabs: [Filter, string, number][] = [
    ["all", "Todas", total],
    ["got", "Desbloqueadas", got.length],
    ["left", "Faltando", total - got.length],
  ];

  return (
    <div className="screen cheevos">
      <header className="cheevos-top">
        <button type="button" className="sq solid" onClick={onBack} aria-label="Voltar para o jogo">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="cheevos-head">
          <span className="crumb">
            {title} · {def.short}
          </span>
          <h1>Conquistas</h1>
        </div>
        <span className="details-status">
          <span className={`dot ${status.dot}`} />
          {status.text}
        </span>
      </header>

      <div className="cheevos-body">
        <aside className="cheevos-side">
          <div className="cheevos-card">
            <span className="cheevos-label">Progresso</span>
            <div className="cheevos-count">
              <span className="n">{got.length}</span>
              <span className="of">de {total}</span>
              <span className="pct">{pct}%</span>
            </div>
            <span className="cheevos-bar">
              <span style={{ width: `${pct}%` }} />
            </span>
            <div className="cheevos-facts">
              <span>
                Pontos
                <br />
                <span className="mono">
                  {int(data?.pointsEarned ?? 0)} / {int(data?.points ?? 0)}
                </span>
              </span>
              <span>
                Última
                <br />
                <span className="v">{last ? last.title : "Nenhuma ainda"}</span>
              </span>
            </div>
          </div>
          <div className="cheevos-note">
            As conquistas valem em qualquer aparelho. O Iserlohn só mostra o progresso. Quem confere é o RetroAchievements, dentro do {emulator}.
          </div>
          <button type="button" className="cheevos-back" onClick={onBack}>
            Voltar ao jogo
          </button>
        </aside>

        <section className="cheevos-main" aria-label="Lista de conquistas">
          <div className="cheevos-tabs" role="tablist">
            {tabs.map(([id, label, n]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                className={filter === id ? "on" : ""}
                onClick={() => {
                  setFilter(id);
                  setFocus(0);
                }}
              >
                {label}
                <span className="mono">{n}</span>
              </button>
            ))}
          </div>
          <ul className="cheevos-list">
            {data === undefined && !error ? (
              <li className="cheevos-empty">Buscando as conquistas…</li>
            ) : !data ? (
              <li className="cheevos-empty">Não deu para ler as conquistas: {error}</li>
            ) : shown.length === 0 ? (
              <li className="cheevos-empty">{filter === "got" ? "Nenhuma desbloqueada ainda." : "Nenhuma faltando. Jogo completo!"}</li>
            ) : (
              shown.map((c, i) => (
                <li
                  key={c.id}
                  ref={(el) => {
                    rows.current[i] = el;
                  }}
                  className={`cheevo${c.earnedAt ? "" : " locked"}${focus === i ? " on" : ""}`}
                >
                  <span className={`cheevo-ico${c.earnedAt ? " got" : ""}`} aria-hidden="true">
                    {c.badge ? <img src={c.badge} alt="" loading="lazy" /> : c.earnedAt ? "✓" : ""}
                  </span>
                  <span className="cheevo-text">
                    <span className="n">{c.title}</span>
                    <span className="d">{c.description}</span>
                  </span>
                  <span className="cheevo-side">
                    <span className="p">{c.points} pts</span>
                    <span className="w">{c.earnedAt ? `${c.hardcore ? "Hardcore · " : ""}${day(c.earnedAt)}` : "Bloqueada"}</span>
                  </span>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>

      <footer className="hints details-hints">
        <span className="hint">
          <span className="key">L1</span>
          Filtro anterior
        </span>
        <span className="hint">
          <span className="key">R1</span>
          Próximo filtro
        </span>
        <span className="hint">
          <span className="key">B</span>
          Voltar
        </span>
      </footer>
    </div>
  );
}
