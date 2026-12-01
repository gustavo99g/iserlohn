// Telas do sync de saves (0.5), no visual do protótipo: "8. Conflito de save" (artboard Conflito)
// e "13. Histórico de saves" (artboard Historico).
import { useEffect, useState } from "react";
import * as api from "./api";
import * as store from "./store";
import { Backdrop } from "./Backdrop";
import { remoteWhen } from "./Play";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";
import "./Sync.css";

/** "ontem 23:40" de um horário em ms. */
const when = (at: number) => remoteWhen({ created_at: new Date(at).toISOString() } as api.SaveVersion);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const playtime = (ms?: number | null) => (ms ? store.formatDuration(ms) : "Não informado");
const sizeLabel = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
const extOf = (name?: string) => {
  const m = name?.match(/\.[^.]+$/);
  return m ? m[0].toLowerCase() : "";
};

type Side = "local" | "server";

/**
 * Tela 8: o save deste aparelho e o do servidor mudaram desde o último sync. ◀▶ escolhe o lado,
 * A continua e abre o jogo, B ("Agora não") volta sem abrir. O lado descartado fica no histórico.
 */
export function Conflict({
  title,
  cover,
  fanart,
  device,
  report,
  localPlayMs,
  onResolve,
  onCancel,
  sound,
}: {
  title: string;
  cover?: string;
  fanart?: string;
  device: string;
  report: api.SyncReport;
  /** Tempo no jogo neste aparelho. */
  localPlayMs?: number;
  onResolve: (keep: Side) => Promise<void>;
  onCancel: () => void;
  sound: (s: Sound) => void;
}) {
  const remote = report.remote;
  const local = report.local;
  // Começa no lado com mais tempo de jogo; empatado ou sem saber, no mais recente.
  const [sel, setSel] = useState<Side>(() => {
    const lt = localPlayMs ?? 0;
    const rt = remote?.play_ms ?? 0;
    if (lt !== rt && lt && rt) return lt > rt ? "local" : "server";
    return (local?.modifiedMs ?? 0) > Date.parse(remote?.created_at ?? "0") ? "local" : "server";
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState<"cta" | "cancel">("cta");

  const options: { id: Side; kind: string; device: string; date: string; time: string; note: string }[] = [
    {
      id: "local",
      kind: "Manter local",
      device: `${device} (este aparelho)`,
      date: local ? capital(when(local.modifiedMs)) : "Sem save",
      time: playtime(localPlayMs),
      note: "Jogado aqui, ainda não enviado",
    },
    {
      id: "server",
      kind: "Usar do servidor",
      device: remote?.device ?? "Servidor",
      date: remote ? capital(remoteWhen(remote)) : "Sem save",
      time: playtime(remote?.play_ms),
      note: remote ? `Enviado pelo ${remote.device}${(remote.play_ms ?? 0) > (localPlayMs ?? 0) ? " · mais tempo de jogo" : ""}` : "",
    },
  ];

  const go = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onResolve(sel);
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  };

  useInput((a: Action) => {
    if (busy) return;
    if (a === "left" || a === "right") {
      sound("move");
      setSel(a === "left" ? "local" : "server");
      setFocus("cta");
    } else if (a === "down") {
      sound("move");
      setFocus("cancel");
    } else if (a === "up") {
      sound("move");
      setFocus("cta");
    } else if (a === "a") {
      sound("ok");
      if (focus === "cancel") onCancel();
      else go();
    } else if (a === "b") {
      sound("back");
      onCancel();
    }
  });

  return (
    <div className="screen conflict">
      <Backdrop path={fanart ?? cover} />
      <div className="conflict-shade" aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-labelledby="conf-title" className="conflict-box">
        <div className="conflict-head">
          {cover && <img src={api.fileUrl(cover)} alt={`Capa de ${title}`} />}
          <div className="conflict-head-text">
            <span className="eyebrow">{title} · antes de jogar</span>
            <h1 id="conf-title">Os dois aparelhos jogaram sem rede</h1>
            <p>O save deste {device} e o do servidor mudaram desde a última sincronização. Escolha qual continuar.</p>
          </div>
        </div>

        <div className="conflict-options">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={o.id === sel}
              className={`conflict-option${o.id === sel ? " on" : ""}`}
              onClick={() => {
                setSel(o.id);
                setFocus("cta");
              }}
            >
              <span className="conflict-kind">
                <span>{o.kind}</span>
                <span className="radio">
                  <span />
                </span>
              </span>
              <span className="conflict-device">{o.device}</span>
              <span className="conflict-facts">
                <span>
                  <span className="k">Salvo em</span>
                  <span className="v">{o.date}</span>
                </span>
                <span>
                  <span className="k">Tempo de jogo</span>
                  <span className="v">{o.time}</span>
                </span>
              </span>
              <span className="conflict-note">{o.note}</span>
            </button>
          ))}
        </div>

        <p className="conflict-history">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7" />
            <path d="M3 4v5h5" />
            <path d="M12 8v4l3 2" />
          </svg>
          {error ? `Não deu certo: ${error}` : <>A versão que você não escolher fica guardada no <span className="link">histórico de saves</span> e pode ser restaurada quando quiser.</>}
        </p>

        <div className="conflict-actions">
          <button type="button" className={`btn-big primary${focus === "cta" ? " on" : ""}`} onClick={go} disabled={busy}>
            {focus === "cta" && <span className="isl-corners" aria-hidden="true" />}
            {busy ? "Sincronizando…" : sel === "server" ? "Usar do servidor e jogar" : "Manter local e jogar"}
          </button>
          <button type="button" className={`btn-big${focus === "cancel" ? " on" : ""}`} onClick={onCancel} disabled={busy}>
            Agora não
          </button>
        </div>
      </div>
    </div>
  );
}

const REASON: Record<string, string> = {
  session: "Fim de sessão",
  offline: "Jogado sem rede",
  conflict: "Descartado no conflito",
  restore: "Restaurado do histórico",
};

/**
 * Tela 13: as versões do save do jogo no servidor. ▲▼ escolhe, A restaura (a versão em uso entra
 * no histórico, então dá para desfazer), B volta.
 */
export function SaveHistory({
  title,
  cfg,
  game,
  keep,
  onClose,
  sound,
}: {
  title: string;
  cfg: api.SyncCfg;
  game: api.GameRef;
  /** Quantas versões o servidor guarda (SAVE_HISTORY). */
  keep?: number;
  onClose: () => void;
  sound: (s: Sound) => void;
}) {
  const [hist, setHist] = useState<api.History | null>(null);
  const [error, setError] = useState("");
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");

  const load = () =>
    api
      .saveHistory(cfg, game)
      .then((h) => {
        setHist(h);
        setSel(0);
      })
      .catch((e) => setError(String(e)));
  useEffect(() => {
    load();
    // Uma vez ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const versions = hist?.versions ?? [];
  const cur = versions[sel];

  const restore = async () => {
    if (!cur || sel === 0 || busy) return;
    setBusy(true);
    setDone("");
    try {
      const r = await api.restoreVersion(cfg, game, cur.hash);
      if (r.offline) setError("Servidor fora do alcance");
      else {
        setDone(`Versão de ${remoteWhen(cur)} restaurada${r.notes.length ? `. ${r.notes[0]}` : " e gravada neste aparelho"}`);
        await load();
      }
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };

  useInput((a: Action) => {
    if (a === "up" || a === "down") {
      const i = Math.max(0, Math.min(versions.length - 1, sel + (a === "up" ? -1 : 1)));
      if (i !== sel) sound("move");
      setSel(i);
    } else if (a === "a") {
      if (sel > 0) {
        sound("ok");
        restore();
      }
    } else if (a === "b") {
      sound("back");
      onClose();
    }
  });

  const empty = !hist
    ? error || "Buscando as versões no servidor…"
    : hist.offline
      ? "O servidor não respondeu. O histórico aparece quando ele estiver no ar."
      : !hist.key
        ? "Este emulador ainda não sincroniza saves."
        : versions.length === 0
          ? "O servidor ainda não tem nenhum save deste jogo. O primeiro vai quando você fechar o jogo."
          : "";

  return (
    <div className="screen history">
      <header className="topbar">
        <button type="button" className="sq solid" onClick={onClose} aria-label="Voltar para o jogo">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="history-title">
          <h1>Histórico de saves</h1>
          <span>
            {title} · {keep ? `as últimas ${keep} versões ficam guardadas` : "versões guardadas no servidor"}
          </span>
        </div>
      </header>

      {empty ? (
        <p className="history-empty">{empty}</p>
      ) : (
        <div className="history-body">
          <ol className="history-list">
            {versions.map((v, i) => (
              <li key={`${v.hash}-${v.created_at}`}>
                <button type="button" aria-pressed={i === sel} className={`history-item${i === sel ? " on" : ""}`} onClick={() => setSel(i)}>
                  <span className={`dot${i === 0 ? " current" : ""}`} />
                  <span className="history-text">
                    <span className="when">{capital(remoteWhen(v))}</span>
                    <span className="meta">
                      {v.device} · {playtime(v.play_ms)}
                    </span>
                  </span>
                  <span className="tag">{i === 0 ? "Em uso" : v.reason === "conflict" ? "Do conflito" : ""}</span>
                </button>
              </li>
            ))}
          </ol>
          {cur && (
            <aside className="history-panel">
              <span className="eyebrow">Versão selecionada</span>
              <span className="history-when">{capital(remoteWhen(cur))}</span>
              <div className="history-facts">
                <span>
                  <span className="k">Aparelho</span>
                  <span className="v">{cur.device}</span>
                </span>
                <span>
                  <span className="k">Tempo de jogo</span>
                  <span className="v">{playtime(cur.play_ms)}</span>
                </span>
                <span>
                  <span className="k">Arquivo</span>
                  <span className="v">
                    {extOf(cur.file_name) || "save"} · {sizeLabel(cur.size)}
                  </span>
                </span>
                <span>
                  <span className="k">Motivo</span>
                  <span className="v">{REASON[cur.reason ?? "session"] ?? "Fim de sessão"}</span>
                </span>
              </div>
              <p>{done || error || "Restaurar troca o save atual por esta versão em todos os aparelhos. O save atual entra no histórico, então dá pra desfazer."}</p>
              {sel === 0 ? (
                <span className="history-current">Este é o save em uso</span>
              ) : (
                <button type="button" className="btn-big primary on" onClick={restore} disabled={busy}>
                  <span className="isl-corners" aria-hidden="true" />
                  {busy ? "Restaurando…" : "Restaurar esta versão"}
                </button>
              )}
            </aside>
          )}
        </div>
      )}

      <footer className="hints">
        {sel > 0 && (
          <span className="hint">
            <span className="key round primary">A</span>Restaurar
          </span>
        )}
        <span className="hint">
          <span className="key round">B</span>Voltar
        </span>
      </footer>
    </div>
  );
}
