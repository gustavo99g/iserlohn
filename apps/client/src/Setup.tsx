// "10. Primeiro uso" no visual do protótipo (artboard PrimeiroUso): passos à esquerda, conteúdo à direita.
// O passo "Servidor" do protótipo fica nas Configurações (Servidor e saves); aqui ficam nome do aparelho, pastas de jogos e emuladores.
// Controle: ▲▼ troca de linha, ◀▶ anda na linha, A confirma, B volta um passo.
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import { MANIFESTS, SYSTEMS, systemById } from "./systems";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

const STEPS = [
  { label: "Este aparelho", hint: "Um nome para reconhecer" },
  { label: "Pastas de jogos", hint: "Onde estão as ROMs" },
  { label: "Emuladores", hint: "Um para cada sistema" },
];
const NAME_IDEAS = ["Portátil do quarto", "Odin 3 Pro", "Viagem"];

type Candidate = { path: string; label: string; count: number; systems: string[] };

/** "/storage/1234-ABCD/games" -> "Cartão SD /games" */
export const prettyDir = (p: string, vols: api.Volume[] = []) => {
  const v = vols.find((x) => x.path && p.startsWith(x.path + "/"));
  if (v?.removable) return `Cartão SD ${p.slice(v.path.length)}`;
  return p;
};

/** Pastas que parecem ter jogos: `<volume>/games`, `<volume>/ROMs` e `<volume>/roms`. */
async function findCandidates(): Promise<{ list: Candidate[]; vols: api.Volume[] }> {
  if (!api.isAndroid) return { list: [], vols: [] };
  const vols = (await api.listVolumes().catch(() => [])).filter((v) => v.path);
  const roots = vols.flatMap((v) => ["games", "ROMs", "roms", "Roms"].map((d) => `${v.path}/${d}`));
  const list: Candidate[] = [];
  for (const root of roots) {
    const sub = await api.scanRoms(root).catch(() => null);
    if (!sub) continue;
    const known = sub.filter((s) => systemById(s.system) && s.count > 0);
    if (!known.length || list.some((c) => c.path.toLowerCase() === root.toLowerCase())) continue;
    list.push({
      path: root,
      label: prettyDir(root, vols),
      count: known.reduce((t, s) => t + s.count, 0),
      systems: known.sort((a, b) => b.count - a.count).map((s) => systemById(s.system)!.short),
    });
  }
  return { list, vols };
}

type Emu = { name: string; pkgs: string[]; systems: string; soon?: string; main: boolean };
const shortOf = (ids: string[]) => ids.map((id) => systemById(id)?.short).filter(Boolean).join(", ");
// Os manifestos (manifests/emulators), na ordem: RetroArch, DuckStation e os outros apps.
// `main`: padrão de algum sistema. Os outros só aparecem quando estão instalados.
const isMain = (id: string) => id === "retroarch" || SYSTEMS.some((d) => d.launcher.kind === "app" && d.launcher.id === id);
const EMULATORS: Emu[] = [
  ...MANIFESTS.filter((m) => m.id === "retroarch" || m.id === "duckstation")
    .sort((a) => (a.id === "retroarch" ? -1 : 1))
    .map((m) => ({ name: m.name, pkgs: m.packages, systems: shortOf(m.recommended ?? m.systems), main: true })),
  ...MANIFESTS.filter((m) => m.id !== "retroarch" && m.id !== "duckstation").map((m) => ({ name: m.name, pkgs: m.packages, systems: shortOf(m.systems), main: isMain(m.id) })),
];

export function Setup({
  initialName,
  initialDirs,
  startStep = 0,
  onDone,
  sound,
}: {
  initialName: string;
  initialDirs: string[];
  startStep?: number;
  onDone: (r: { deviceName: string; romsDirs: string[] }) => void;
  sound: (s: Sound) => void;
}) {
  const [step, setStep] = useState(startStep);
  const [name, setName] = useState(initialName || "Odin 3");
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [vols, setVols] = useState<api.Volume[]>([]);
  const [on, setOn] = useState<Set<string>>(new Set(initialDirs));
  const [extra, setExtra] = useState("");
  const [typing, setTyping] = useState(false);
  const [installed, setInstalled] = useState<Set<string> | null>(null);
  const [pos, setPos] = useState(startStep === 1 ? { r: 0, c: 0 } : { r: 99, c: 99 });
  const nameRef = useRef<HTMLInputElement>(null);
  const extraRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    findCandidates().then(({ list, vols }) => {
      setVols(vols);
      setCands(list);
      // Sem nada marcado, marca a pasta com mais jogos.
      setOn((cur) => (cur.size || !list.length ? cur : new Set([[...list].sort((a, b) => b.count - a.count)[0].path])));
    });
    api
      .listInstalledApps()
      .then((l) => setInstalled(new Set(l.map((e) => e.packageName))))
      .catch(() => setInstalled(new Set()));
  }, []);

  // Pastas digitadas à mão entram na lista como mais uma opção.
  const typed = [...on].filter((p) => !cands?.some((c) => c.path === p)).map((p) => ({ path: p, label: prettyDir(p, vols), count: -1, systems: [] as string[] }));
  const folders = [...(cands ?? []), ...typed];

  const last = step === STEPS.length - 1;
  const actions: { label: string; act: () => void }[] = [];
  if (step > 0) actions.push({ label: "Voltar", act: () => go(step - 1) });
  actions.push({ label: last ? "Começar" : "Continuar", act: () => (last ? finish() : go(step + 1)) });

  // Linhas focáveis de cada passo; a última é sempre a dos botões.
  const rows: string[][] =
    step === 0
      ? [["name"], NAME_IDEAS.map((_, i) => `idea${i}`), actions.map((_, i) => `act${i}`)]
      : step === 1
        ? [...folders.map((f) => [`dir:${f.path}`]), ["other"], actions.map((_, i) => `act${i}`)]
        : [actions.map((_, i) => `act${i}`)];
  const r = Math.min(pos.r, rows.length - 1);
  const focused = rows[r][Math.min(pos.c, rows[r].length - 1)];

  function go(next: number) {
    sound(next < step ? "back" : "ok");
    setStep(next);
    // Começa no botão principal; no passo das pastas, na primeira pasta.
    setPos(next === 1 ? { r: 0, c: 0 } : { r: 99, c: 99 });
    setTyping(false);
  }
  function finish() {
    sound("ok");
    onDone({ deviceName: name.trim() || "Odin 3", romsDirs: folders.map((f) => f.path).filter((p) => on.has(p)) });
  }
  const toggle = (p: string) => {
    const next = new Set(on);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    setOn(next);
    sound("move");
  };
  const addExtra = () => {
    const p = extra.trim().replace(/\/+$/, "");
    if (p) setOn(new Set([...on, p]));
    setExtra("");
    setTyping(false);
  };
  const activate = (id: string) => {
    if (id === "name") return nameRef.current?.focus();
    if (id.startsWith("idea")) {
      sound("ok");
      return setName(NAME_IDEAS[Number(id.slice(4))]);
    }
    if (id.startsWith("dir:")) return toggle(id.slice(4));
    if (id === "other") {
      setTyping(true);
      return setTimeout(() => extraRef.current?.focus(), 0);
    }
    if (id.startsWith("act")) actions[Number(id.slice(3))].act();
  };

  useInput((a: Action) => {
    if (document.activeElement instanceof HTMLInputElement) {
      if (a === "b" || a === "a") (document.activeElement as HTMLInputElement).blur();
      return;
    }
    if (a === "up" || a === "down") {
      const nr = Math.max(0, Math.min(rows.length - 1, r + (a === "up" ? -1 : 1)));
      if (nr !== r) sound("move");
      setPos({ r: nr, c: nr === rows.length - 1 ? rows[nr].length - 1 : 0 });
    } else if (a === "left" || a === "right") {
      const c = Math.min(pos.c, rows[r].length - 1);
      const nc = Math.max(0, Math.min(rows[r].length - 1, c + (a === "left" ? -1 : 1)));
      if (nc !== c) sound("move");
      setPos({ r, c: nc });
    } else if (a === "a") activate(focused);
    else if (a === "b" && step > 0) go(step - 1);
  });

  const ring = (id: string) => (focused === id ? " on" : "");

  return (
    <div className="screen setup">
      <aside className="setup-side">
        <span className="setup-brand">
          <img src="/logo-simples.svg" width={28} height={28} alt="" aria-hidden="true" />
          Iserlohn
        </span>
        <ol className="setup-steps">
          {STEPS.map((s, i) => (
            <li key={s.label}>
              <span className={`setup-num${i === step ? " now" : i < step ? " done" : ""}`}>{i < step ? "✓" : i + 1}</span>
              <span className="setup-step-text">
                <span className={`setup-label${i <= step ? " lit" : ""}`}>{s.label}</span>
                <span className="setup-hint">{s.hint}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="setup-note">Você pode mudar tudo isso depois em Configurações. O servidor de saves fica em Configurações, Servidor e saves.</p>
      </aside>

      <section className="setup-main">
        {step === 0 && (
          <div className="setup-block">
            <h1>Dê um nome a este aparelho</h1>
            <p>Ele aparece no fim de cada sessão e, quando o sync chegar, nos saves e no histórico, para você saber onde jogou por último.</p>
            <label className="setup-field">
              Nome
              <input ref={nameRef} className={`setup-input name${ring("name")}`} value={name} onChange={(e) => setName(e.target.value)} onFocus={() => setPos({ r: 0, c: 0 })} />
            </label>
            <div className="setup-chips">
              {NAME_IDEAS.map((n, i) => (
                <button key={n} type="button" className={`setup-chip${ring(`idea${i}`)}`} onClick={() => setName(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="setup-block folders">
            <h1>Onde estão seus jogos?</h1>
            <p>{cands === null ? "Procurando pastas com ROMs…" : folders.length ? "Achamos estas pastas com ROMs e dumps. Marque as que o Iserlohn deve usar." : "Não achamos nenhuma pasta games ou ROMs com jogos. Escolha a pasta à mão."}</p>
            {folders.map((f) => {
              const checked = on.has(f.path);
              return (
                <button key={f.path} type="button" role="checkbox" aria-checked={checked} className={`setup-folder${checked ? " checked" : ""}${ring(`dir:${f.path}`)}`} onClick={() => toggle(f.path)}>
                  <span className="setup-box">
                    {checked && (
                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0f1620" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12l5 5 9-10" />
                      </svg>
                    )}
                  </span>
                  <span className="setup-folder-text">
                    <span className="setup-folder-path">{f.label}</span>
                    <span className="setup-folder-meta">{f.count < 0 ? "Escolhida à mão" : `${f.count} arquivos · ${f.systems.slice(0, 6).join(", ")}`}</span>
                  </span>
                </button>
              );
            })}
            {typing ? (
              <div className="setup-other">
                <input ref={extraRef} className="setup-input" placeholder="/storage/emulated/0/ROMs" value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addExtra()} onBlur={addExtra} />
              </div>
            ) : (
              <button type="button" className={`setup-btn${ring("other")}`} onClick={() => activate("other")}>
                {focused === "other" && <span className="isl-corners" aria-hidden="true" />}
                Escolher outra pasta
              </button>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="setup-block">
            <h1>Emuladores</h1>
            <p>Cada sistema abre num emulador. Estes são os que o Iserlohn usa; a escolha de cada sistema fica em Configurações, Emuladores.</p>
            <div className="setup-emus">
            {EMULATORS.map((e) => {
              const ok = e.pkgs.some((p) => installed?.has(p));
              if (!e.main && !ok) return null;
              return (
                <div key={e.name} className="setup-folder static">
                  <span className="setup-folder-text">
                    <span className="setup-folder-path">{e.name}</span>
                    <span className="setup-folder-meta">{e.soon ?? e.systems}</span>
                  </span>
                  <span className={`badge${ok ? " ok" : ""}`}>{e.soon ? "Em breve" : installed === null ? "Procurando…" : ok ? "Instalado" : "Não encontrado"}</span>
                </div>
              );
            })}
            </div>
          </div>
        )}

        <div className="setup-actions">
          {actions.map((x, i) => {
            const primary = i === actions.length - 1;
            return (
              <button key={x.label} type="button" className={`btn-big${primary ? " primary" : ""}${ring(`act${i}`)}`} onClick={x.act}>
                {focused === `act${i}` && <span className="isl-corners" aria-hidden="true" />}
                {x.label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
