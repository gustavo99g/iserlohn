// Telas em volta do jogo, no visual do protótipo: "4. Abrindo no RetroArch" (artboard Abrindo)
// e "5. Fim da sessão" (artboard Sessao). Enquanto o servidor não existe (0.5), o que lá fala de
// baixar e enviar save vira o equivalente local: o save encontrado no aparelho.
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
  sound,
}: {
  title: string;
  cover?: string;
  ratio: number;
  rom: string;
  opening: Opening;
  onLaunch: () => Promise<void>;
  onCancel: () => void;
  sound: (s: Sound) => void;
}) {
  const [steps, setSteps] = useState<Step[]>([
    { state: "doing", text: "Procurando o save mais recente…" },
    { state: "todo", text: opening.core ? `Núcleo ${coreName(opening.core)} no ${opening.emulator}` : `${opening.emulator} neste aparelho` },
    { state: "todo", text: `Abrindo o ${opening.emulator}…` },
  ]);
  const [progress, setProgress] = useState(8);
  const cancelled = useRef(false);
  const launch = useRef(onLaunch);
  launch.current = onLaunch;

  useEffect(() => {
    cancelled.current = false;
    const set = (i: number, s: Step) => setSteps((all) => all.map((x, j) => (j === i ? s : x)));
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      const found = await api.gameSaves(rom, opening.emuId, opening.names, opening.serials, undefined, opening.discs).catch(() => null);
      const last = found?.saves[0] ?? found?.states[0];
      if (cancelled.current) return;
      set(0, { state: "done", text: last ? `Save mais recente encontrado (${whenShort(last.modified_ms)})` : "Nenhum save ainda: o jogo começa do zero" });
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
          <p className="opening-note">Quando você fechar o jogo, o Iserlohn volta sozinho, conta o tempo da sessão e confere o save.</p>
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

type SaveRow = { name: string; path: string };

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
export function SessionEnd({ ended, device, onHome, onAgain, sound }: { ended: Ended; device?: string; onHome: () => void; onAgain: () => void; sound: (s: Sound) => void }) {
  const [rows, setRows] = useState<SaveRow[] | null>(null);
  const [focus, setFocus] = useState(0);

  useEffect(() => {
    // Folga de alguns segundos: o relógio do arquivo e o da sessão nem sempre batem.
    const since = ended.startedAt - 5000;
    api
      .gameSaves(ended.rom, ended.emuId ?? "retroarch", ended.names, ended.serials, since)
      .then((f) => {
        // Códigos de disco achados pelos states desta sessão: os Detalhes passam a achar esses states.
        if (ended.game) store.addSerials(ended.game, f.serials ?? []);
        setRows([
          ...f.saves.filter((s) => s.modified_ms >= since).map((s) => ({ name: fileName(s.path), path: `${relPath(s.path)} · alterado às ${store.formatClock(s.modified_ms)}` })),
          ...f.states.filter((s) => s.modified_ms >= since).map((s) => ({ name: f.labels?.[s.path] ?? stateLabel(s.path), path: `${relPath(s.path)} · alterado às ${store.formatClock(s.modified_ms)}` })),
        ]);
      })
      .catch(() => setRows([]));
  }, [ended.rom, ended.startedAt, ended.emuId, ended.names, ended.serials, ended.game]);

  const actions = [onHome, onAgain];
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
            {rows.map((r) => (
              <SaveItem key={r.name + r.path} {...r} badge="Só neste aparelho" />
            ))}
          </div>
        )}
      </section>

      <div className="session-actions">
        {["Voltar ao início", "Jogar de novo"].map((label, i) => (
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
