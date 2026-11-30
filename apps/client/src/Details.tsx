// "3. Detalhes do jogo" no visual do protótipo (artboard Jogo): fanart à direita, capa e print,
// tempo e sessões, ações e as abas de saves. O que lá depende do servidor (sync, histórico)
// vira o equivalente local; Conquistas (RetroAchievements) fica para depois e o lugar vai para os Extras.
// Controle: ◀▶ escolhe a ação, A confirma, L1/R1 troca a aba, X favorita, B volta.
import { useEffect, useState } from "react";
import * as api from "./api";
import * as store from "./store";
import { CORE_OPTIONS, SystemDef, launcherFor } from "./systems";
import { SaveItem, coreName } from "./Play";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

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
  cores,
  fav,
  paused,
  onPlay,
  onCore,
  onExtras,
  onScrape,
  scraping,
  onFav,
  onBack,
  sound,
}: {
  game: api.Game;
  title: string;
  def: SystemDef;
  play?: store.PlayRecord;
  cores: Record<string, string>;
  fav: boolean;
  paused: boolean;
  onPlay: () => void;
  onCore: () => void;
  onExtras: () => void;
  /** Baixa de novo as artes só deste jogo (troca as que vieram erradas). */
  onScrape: () => void;
  scraping: boolean;
  onFav: () => void;
  onBack: () => void;
  sound: (s: Sound) => void;
}) {
  const [tab, setTab] = useState<Tab>("saves");
  const [files, setFiles] = useState<api.GameSaves | null>(null);
  const [focus, setFocus] = useState(0);

  useEffect(() => {
    setFiles(null);
    api.gameSaves(game.path).then(setFiles).catch(() => setFiles({ saves: [], states: [] }));
  }, [game.path]);

  const l = launcherFor(def, cores);
  const soon = l.kind === "soon";
  const canSwap = (CORE_OPTIONS[def.id]?.length ?? 0) > 1;
  const extras = game.media.extras.length;
  const actions: { label: string; act: () => void }[] = [{ label: soon ? "Em breve" : "Jogar", act: onPlay }];
  if (canSwap) actions.push({ label: "Trocar emulador", act: onCore });
  if (extras) actions.push({ label: `Extras`, act: onExtras });
  actions.push({ label: scraping ? "Baixando…" : "Baixar artes", act: () => !scraping && onScrape() });

  useInput((a: Action) => {
    if (paused) return;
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
    else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  const meta = game.meta ?? undefined;
  const bg = game.media.fanart ?? game.media.screenshot ?? game.media.titlescreen;
  const shot = game.media.screenshot ?? game.media.titlescreen;
  const emulator = l.kind === "retroarch" ? `no RetroArch com o núcleo ${coreName(l.core)}` : l.kind === "duckstation" ? "no DuckStation" : `pelo ${l.emulator} (a partir da 0.4)`;
  const romShown = game.path.replace(/^\/storage\/[^/]+\//, "/");

  const list = files ? (tab === "saves" ? files.saves : files.states) : null;
  const rows =
    list === null
      ? [{ name: "Procurando…", meta: "RetroArch/saves e RetroArch/states" }]
      : list.length === 0
        ? [{ name: tab === "saves" ? "Nenhum save ainda" : "Nenhum save state ainda", meta: tab === "saves" ? "O save aparece aqui depois que você salvar no jogo" : "Os states do RetroArch aparecem aqui (menu do RetroArch, Salvar state)" }]
        : list.slice(0, 4).map((f) => ({
            name: tab === "saves" ? f.path.split("/").pop() ?? f.path : slotOf(f.path),
            meta: `${tab === "saves" ? "Salvo " + when(f.modified_ms).toLowerCase() : when(f.modified_ms)} neste aparelho · ${kb(f.size)}`,
            badge: "Só neste aparelho",
          }));

  return (
    <div className="screen details">
      {bg && <img className="details-bg" src={api.fileUrl(bg)} alt="" aria-hidden="true" />}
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
          {shot && <img className="details-shot" src={api.fileUrl(shot)} alt={`Tela de ${title}`} />}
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

          <div className="details-actions">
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
                {x.label === "Extras" && <span className="count">{extras}</span>}
              </button>
            ))}
          </div>

          <div className="details-tabs">
            {(["saves", "states"] as Tab[]).map((t) => (
              <button key={t} type="button" className={`details-tab${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>
                {t === "saves" ? "Saves do jogo" : "Save states"}
              </button>
            ))}
          </div>

          <div className="details-rows">
            {rows.map((r) => (
              <SaveItem key={r.name + r.meta} name={r.name} path={r.meta} badge={"badge" in r ? r.badge : undefined} />
            ))}
          </div>
        </div>
      </div>

      <footer className="hints details-hints">
        <span className="hint">
          <span className="key round primary">A</span>
          {actions[Math.min(focus, actions.length - 1)].label === "Trocar emulador" ? "Trocar" : actions[Math.min(focus, actions.length - 1)].label === "Extras" ? "Abrir" : actions[Math.min(focus, actions.length - 1)].act === onPlay ? "Jogar" : "Baixar"}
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
