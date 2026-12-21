// Telas em volta do jogo, no visual do protótipo: "4. Abrindo no RetroArch" (artboard Abrindo)
// e "5. Fim da sessão" (artboard Sessao). Com o servidor configurado (0.5), a tela 4 baixa o save
// mais novo antes de abrir e a 5 envia o que mudou; sem ele, mostram o save do aparelho.
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";
import { coreName } from "./systems";

type StepState = "done" | "doing" | "error" | "todo";
type Step = { state: StepState; text: string };

export { coreName };

/** `emuId`: id do manifesto ou "retroarch", para procurar os saves onde esse emulador guarda. */
export type Opening = { emulator: string; packageName: string; core?: string; emuId: string; names: string[]; serials?: string[]; discs?: string[] };

const Check = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

function StepIcon({ state }: { state: StepState }) {
  if (state === "done") return <span className="step-ico done"><Check /></span>;
  if (state === "error") return <span className="step-ico error">!</span>;
  return (
    <span className={`step-ico ${state}`}>
      <span />
    </span>
  );
}

/** "ontem 23:40", "hoje 01:12", "28/10 21:10" */
const whenShort = (at: number) => {
  const day = store.formatWhen(at);
  const clock = store.formatClock(at);
  if (day === "hoje" || day === "ontem") return `${day} ${clock}`;
  return `${new Date(at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${clock}`;
};

/** Data curta de um save do servidor: "ontem 23:40". */
export const remoteWhen = (v: api.SaveVersion) => whenShort(Date.parse(v.created_at));

/** Primeiro passo da tela 4 com o servidor: o texto do passo, ou o conflito para a tela 8. */
async function syncStep(sync: { cfg: api.SyncCfg; game: api.GameRef }): Promise<Step | { conflict: api.SyncReport }> {
  try {
    const r = await api.syncBefore(sync.cfg, sync.game);
    if (r.offline) return { state: "error", text: "Servidor fora do alcance: abrindo com o save deste aparelho" };
    const from = r.remote ? `${r.remote.device}, ${remoteWhen(r.remote)}` : "";
    const states = r.statesDown.length ? ` e ${r.statesDown.length === 1 ? "1 save state" : `${r.statesDown.length} save states`}` : "";
    switch (r.save) {
      case "conflict":
        return { conflict: r };
      case "download":
        return { state: "done", text: `Save mais recente baixado (${from})${states}` };
      case "upload":
        return { state: "done", text: `Save deste aparelho enviado ao servidor${states ? `, baixados${states.slice(2)}` : ""}` };
      case "up_to_date":
        return { state: "done", text: `Save em dia com o servidor${from ? ` (${from})` : ""}${states ? `, baixado${states.slice(2)}` : ""}` };
      case "unsupported":
        return { state: "done", text: "Este emulador ainda não sincroniza saves: usando o deste aparelho" };
      default:
        return { state: "done", text: r.notes[0] ?? "Nenhum save ainda: o jogo começa do zero" };
    }
  } catch (e) {
    return { state: "error", text: `Não sincronizou (${e}): abrindo com o save deste aparelho` };
  }
}

/**
 * Tela 4: confere o save e o emulador, abre o jogo e fica na tela até o emulador fechar.
 * B cancela antes de abrir; depois de aberto, B volta para a lista.
 */
export function Launching({
  title,
  cover,
  ratio,
  rom,
  opening,
  onLaunch,
  onCancel,
  sync,
  onConflict,
  sound,
}: {
  title: string;
  cover?: string;
  ratio: number;
  rom: string;
  opening: Opening;
  /** Servidor e jogo, quando o sync está ligado. */
  sync?: { cfg: api.SyncCfg; game: api.GameRef };
  /** Os dois lados mudaram: a tela 8 decide. */
  onConflict: (r: api.SyncReport) => void;
  onLaunch: () => Promise<void>;
  onCancel: () => void;
  sound: (s: Sound) => void;
}) {
  const [steps, setSteps] = useState<Step[]>([
    { state: "doing", text: sync ? "Conferindo o save no servidor…" : "Procurando o save mais recente…" },
    { state: "todo", text: opening.core ? `Núcleo ${coreName(opening.core)} no ${opening.emulator}` : `${opening.emulator} neste aparelho` },
    { state: "todo", text: `Abrindo o ${opening.emulator}…` },
  ]);
  const [progress, setProgress] = useState(8);
  const cancelled = useRef(false);
  const launch = useRef(onLaunch);
  launch.current = onLaunch;
  const onConflictRef = useRef(onConflict);
  onConflictRef.current = onConflict;

  useEffect(() => {
    cancelled.current = false;
    const set = (i: number, s: Step) => setSteps((all) => all.map((x, j) => (j === i ? s : x)));
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      const synced = sync ? await syncStep(sync) : null;
      if (cancelled.current) return;
      if (synced && "conflict" in synced) return onConflictRef.current(synced.conflict);
      if (synced) {
        set(0, synced);
      } else {
        const found = await api.gameSaves(rom, opening.emuId, opening.names, opening.serials, undefined, opening.discs).catch(() => null);
        const last = found?.saves[0] ?? found?.states[0];
        if (cancelled.current) return;
        set(0, { state: "done", text: last ? `Save mais recente encontrado (${whenShort(last.modified_ms)})` : "Nenhum save ainda: o jogo começa do zero" });
      }
      setProgress(34);
      set(1, { state: "doing", text: steps[1].text });

      const installed = await api.listInstalledApps().catch(() => null);
      if (cancelled.current) return;
      // Sem a lista (erro do Android), segue e deixa o próprio intent dizer se falhou.
      if (installed && !installed.some((e) => e.packageName === opening.packageName)) {
        set(1, { state: "error", text: `${opening.emulator} não está instalado neste aparelho` });
        return;
      }
      set(1, {
        state: "done",
        text: opening.core ? `Núcleo ${coreName(opening.core)} encontrado no ${opening.emulator}` : `${opening.emulator} encontrado neste aparelho`,
      });
      setProgress(62);
      set(2, { state: "doing", text: `Abrindo o ${opening.emulator}…` });
      await wait(450);
      if (cancelled.current) return;
      setProgress(78);
      try {
        await launch.current();
        setProgress(100);
      } catch (e) {
        set(2, { state: "error", text: `Não abriu: ${e}` });
      }
    })();
    return () => {
      cancelled.current = true;
    };
    // Roda uma vez por jogo aberto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rom]);

  useInput((a: Action) => {
    if (a === "b" || a === "a") {
      sound("back");
      cancelled.current = true;
      onCancel();
    }
  });

  return (
    <div className="screen opening">
      <div className="opening-body">
        {cover ? (
          <img className="opening-cover" src={api.fileUrl(cover)} alt={`Capa de ${title}`} />
        ) : (
          <div className="opening-cover blank" style={{ height: 300 / ratio }}>
            <span>{title}</span>
          </div>
        )}
        <div className="opening-col">
          <span className="eyebrow">Preparando</span>
          <h1 className="opening-title">{title}</h1>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={i} className={s.state}>
                <StepIcon state={s.state} />
                {s.text}
              </li>
            ))}
          </ol>
          <div className="bar">
            <div style={{ width: `${progress}%` }} />
          </div>
          <p className="opening-note">Quando você fechar o jogo, o Iserlohn volta sozinho, conta o tempo da sessão e {sync ? "envia o save" : "confere o save"}.</p>
          <div className="opening-actions">
            <button type="button" className="btn-big" onClick={onCancel}>
              Cancelar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export type Ended = {
  title: string;
  rom: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  totalMs: number;
  sessions: number;
  week: { ms: number; games: number };
  /** Capa do jogo (caminho no aparelho), quando a biblioteca tem. */
  cover?: string;
  /** Emulador que rodou o jogo (id do manifesto ou "retroarch"), o nome dele e os nomes do jogo para achar os saves. */
  emuId?: string;
  emuName?: string;
  names?: string[];
  /** Caminho do jogo na biblioteca e os códigos de disco já conhecidos dele. */
  game?: string;
  serials?: string[];
};

type SaveRow = { name: string; path: string; file: string; kind: "save" | "state" };

const relPath = (p: string) => p.replace(/^\/storage\/emulated\/0\//, "").replace(/\/[^/]*$/, "");
const stateLabel = (file: string) => {
  if (/\.ppst$/i.test(file)) return "Save state do PPSSPP";
  const m = file.match(/\.state(\d*|\.auto)$/);
  if (!m) return "Save state";
  if (m[1] === ".auto") return "Save state automático";
  return `Save state, slot ${m[1] || "0"}`;
};
const fileName = (p: string) => p.split("/").pop() ?? p;
/** Onde o Iserlohn procura os saves de cada emulador (o mesmo do Rust, em `game_saves`). */
const savesWhere = (emuId: string, emuName: string) => {
  switch (emuId) {
    case "retroarch":
      return "ao lado da ROM, em RetroArch/saves e em RetroArch/states";
    case "duckstation":
      return "nos cartões de memória e nos save states do DuckStation";
    case "ppsspp":
      return "em PSP/SAVEDATA e PSP/PPSSPP_STATE";
    case "armsx2":
    case "nethersx2":
      return `nos cartões de memória e nos save states do ${emuName}`;
    default:
      return `na pasta do ${emuName}, que o Android esconde dos outros apps`;
  }
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Tela 5: quanto você jogou, os números da semana e os saves que mudaram no jogo. */
export function SessionEnd({
  ended,
  device,
  sync,
  onHome,
  onAgain,
  onHistory,
  sound,
}: {
  ended: Ended;
  device?: string;
  /** Servidor e jogo, quando o sync está ligado: os saves que mudaram são enviados. */
  sync?: { cfg: api.SyncCfg; game: api.GameRef };
  onHome: () => void;
  onAgain: () => void;
  /** "Ver saves": o histórico do jogo (tela 13). */
  onHistory?: () => void;
  sound: (s: Sound) => void;
}) {
  const [rows, setRows] = useState<SaveRow[] | null>(null);
  const [focus, setFocus] = useState(0);
  // Envio ao servidor: undefined enquanto envia, null sem servidor.
  const [sent, setSent] = useState<api.SyncReport | null | undefined>(sync ? undefined : null);
  const [sendError, setSendError] = useState("");
  useEffect(() => {
    if (!sync) return;
    const since = ended.startedAt - 5000;
    api
      .syncAfter(sync.cfg, sync.game, since)
      .then((r) => {
        // Sem servidor agora: fica na fila e sobe quando ele responder de novo.
        if (r.offline) store.addPending({ game: sync.game, since });
        else store.removePending(sync.game.romPath);
        setSent(r);
      })
      .catch((e) => {
        store.addPending({ game: sync.game, since });
        setSendError(String(e));
        setSent(null);
      });
    // Uma vez por sessão.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended.startedAt]);

  useEffect(() => {
    // Folga de alguns segundos: o relógio do arquivo e o da sessão nem sempre batem.
    const since = ended.startedAt - 5000;
    api
      .gameSaves(ended.rom, ended.emuId ?? "retroarch", ended.names, ended.serials, since)
      .then((f) => {
        // Códigos de disco achados pelos states desta sessão: os Detalhes passam a achar esses states.
        if (ended.game) store.addSerials(ended.game, f.serials ?? []);
        setRows([
          ...f.saves.filter((s) => s.modified_ms >= since).map((s) => ({ name: fileName(s.path), path: `${relPath(s.path)} · alterado às ${store.formatClock(s.modified_ms)}`, file: fileName(s.path), kind: "save" as const })),
          ...f.states.filter((s) => s.modified_ms >= since).map((s) => ({ name: f.labels?.[s.path] ?? stateLabel(s.path), path: `${relPath(s.path)} · alterado às ${store.formatClock(s.modified_ms)}`, file: fileName(s.path), kind: "state" as const })),
        ]);
      })
      .catch(() => setRows([]));
  }, [ended.rom, ended.startedAt, ended.emuId, ended.names, ended.serials, ended.game]);

  const labels = ["Voltar ao início", "Jogar de novo", ...(onHistory ? ["Ver saves"] : [])];
  const actions = [onHome, onAgain, ...(onHistory ? [onHistory] : [])];
  /** Situação de cada arquivo no servidor, no selo à direita. */
  const badgeOf = (r: SaveRow): { text: string; ok?: boolean } => {
    if (sent === undefined) return { text: "Enviando…" };
    if (sent === null) return { text: sendError ? "Não enviado" : "Só neste aparelho" };
    if (sent.offline) return { text: "Na fila · sobe quando o servidor voltar" };
    if (r.kind === "state") return sent.statesUp.includes(r.file) ? { text: "Enviado", ok: true } : { text: "Só neste aparelho" };
    if (sent.save === "upload" || sent.save === "up_to_date") return { text: "Enviado", ok: true };
    if (sent.save === "conflict") return { text: "Conflito: você escolhe ao jogar" };
    return { text: "Só neste aparelho" };
  };
  // Muitos states numa sessão: a lista rola com ▲▼, sem empurrar os botões para fora da tela.
  const listRef = useRef<HTMLDivElement>(null);
  const where = savesWhere(ended.emuId ?? "retroarch", ended.emuName ?? "RetroArch");
  useInput((a: Action) => {
    if (a === "up" || a === "down") {
      listRef.current?.scrollBy({ top: a === "up" ? -64 : 64, behavior: "smooth" });
    } else if (a === "left" || a === "right") {
      const next = Math.max(0, Math.min(actions.length - 1, focus + (a === "left" ? -1 : 1)));
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "a") {
      sound("ok");
      actions[focus]();
    } else if (a === "b") {
      sound("back");
      onHome();
    }
  });

  const minutes = Math.max(1, Math.round(ended.durationMs / 60000));
  const played = minutes < 60 ? plural(minutes, "minuto", "minutos") : store.formatDuration(ended.durationMs);
  const avg = ended.sessions ? ended.totalMs / ended.sessions : 0;

  return (
    <div className="screen session">
      <div className="session-top">
        {ended.cover && <img className="session-cover" src={api.fileUrl(ended.cover)} alt={`Capa de ${ended.title}`} />}
        <div className="session-head">
          <span className="eyebrow">Sessão encerrada · {ended.title}</span>
          <h1>Você jogou {played}</h1>
          <p>
            De {store.formatClock(ended.startedAt)} a {store.formatClock(ended.endedAt)} {device ? `no ${device}` : "neste aparelho"}. Total no jogo agora: {store.formatDuration(ended.totalMs)}.
          </p>
        </div>
      </div>

      <div className="stat-cards">
        <div className="stat-card">
          <span className="k">Esta semana</span>
          <span className="v">{store.formatDuration(ended.week.ms)}</span>
          <span className="k">em {plural(ended.week.games, "jogo", "jogos")}</span>
        </div>
        <div className="stat-card">
          <span className="k">Sessões neste jogo</span>
          <span className="v">{ended.sessions}</span>
          <span className="k">média de {store.formatDuration(avg)}</span>
        </div>
      </div>

      <section className="save-list">
        <h2>
          Saves encontrados depois do jogo
          {rows && rows.length > 3 && <span className="save-count"> · {rows.length} · ▲▼ para ver todos</span>}
        </h2>
        {rows === null ? (
          <SaveItem name="Procurando os saves…" path={where} />
        ) : rows.length === 0 ? (
          <SaveItem name="Nenhum save mudou nesta sessão" path={`Procurei ${where}`} />
        ) : (
          <div className="save-scroll" ref={listRef}>
            {rows.map((r) => {
              const b = badgeOf(r);
              return <SaveItem key={r.name + r.path} name={r.name} path={r.path} badge={b.text} ok={b.ok} />;
            })}
          </div>
        )}
        {sendError && <SaveItem name="O envio ao servidor falhou" path={sendError} />}
      </section>

      <div className="session-actions">
        {labels.map((label, i) => (
          <button
            key={label}
            type="button"
            className={`btn-big${i === 0 ? " primary" : ""}${focus === i ? " on" : ""}`}
            onClick={actions[i]}
          >
            {focus === i && <span className="isl-corners" aria-hidden="true" />}
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SaveItem({ name, path, badge, ok }: { name: string; path: string; badge?: string; ok?: boolean }) {
  return (
    <div className="save-item">
      <div className="save-ico">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 3h11l3 3v15H5z" />
          <path d="M8 3v5h7V3" />
          <path d="M8 21v-6h8v6" />
        </svg>
      </div>
      <div className="save-text">
        <span className="save-name">{name}</span>
        <span className="save-path">{path}</span>
      </div>
      {badge && <span className={`badge${ok ? " ok" : ""}`}>{badge}</span>}
    </div>
  );
}
