// Emuladores no visual do protótipo: "9. Emuladores por sistema" (artboard Emuladores), "9b. Escolher
// emulador ao jogar" (EscolherEmulador) e "9c. Emulador não encontrado" (ErroEmulador).
// O protótipo abre a tela 9 a partir de Aparelhos (6), que ainda não existe: aqui ela abre pelas
// Configurações. O que lá fala do servidor ("seu save está seguro no servidor") vira o equivalente local.
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import { EmuOption, Manifest, SystemDef, type BiosState, biosCheck, biosText, chosenOption, installedPackage, launcherOf, optionsFor, type EmuPrefs } from "./systems";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

/** As pastas de BIOS lidas e quais delas são a pasta comum (`games/BIOS`). */
type Bios = { scan: api.BiosDir[]; shared: string[] } | null;

/** A situação do sistema neste aparelho, para a lista e o selo do cabeçalho. */
export function healthOf(def: SystemDef, prefs: EmuPrefs, installed: Set<string> | null, bios: Bios) {
  if (def.launcher.kind === "soon") return { ok: false, status: "Em breve", current: `${def.launcher.emulator} (ainda não abre pelo Iserlohn)` };
  const opts = optionsFor(def);
  const ch = chosenOption(def, prefs);
  const l = launcherOf(def, ch.id);
  const current = opts.find((o) => o.id === ch.id)?.name ?? (l.kind === "app" ? l.app.name : "");
  const has = (o: EmuOption) => !!installedPackage(o.app, installed);
  if (l.kind !== "soon" && installed && !installedPackage(l.app, installed)) {
    return opts.some(has)
      ? { ok: false, status: "Emulador não encontrado", current }
      : { ok: false, status: "Nenhum instalado", current: "Instale um emulador" };
  }
  if (bios && l.kind !== "soon") {
    const b = biosCheck(def.id, l.app, bios.scan, bios.shared);
    if (b.state === "missing" || b.state === "copy") return { ok: false, status: "BIOS faltando", current };
  }
  return { ok: true, status: "Pronto", current };
}

/** Na lista de opções, a BIOS só aparece quando há algo a fazer (o painel embaixo mostra a encontrada). */
const optBios = (b?: BiosState) => (b && b.state !== "ok" && b.state !== "none" ? biosText(b) : "");

const Radio = ({ on }: { on: boolean }) => (
  <span className={`emu-radio${on ? " on" : ""}`} aria-hidden="true">
    <span />
  </span>
);

/** Os apps que faltam para as opções do sistema (o RetroArch entra uma vez só). */
const missingApps = (opts: EmuOption[], installed: Set<string> | null) => {
  if (!installed) return [] as Manifest[];
  const seen = new Set<string>();
  return opts
    .filter((o) => !installedPackage(o.app, installed))
    .map((o) => o.app)
    .filter((m) => !seen.has(m.id) && !!seen.add(m.id));
};

/** Tela 9: um emulador por sistema, com o que falta em cada um. */
export function EmulatorsScreen({
  systems,
  prefs,
  installed,
  bios,
  storageOk,
  deviceName,
  checkedAt,
  exceptions,
  onChoose,
  onClearExceptions,
  onInstall,
  onAccess,
  onClose,
  sound,
}: {
  systems: SystemDef[];
  prefs: EmuPrefs;
  installed: Set<string> | null;
  bios: Bios;
  /** Acesso a todos os arquivos (para ler o cartão SD). */
  storageOk: boolean | null;
  deviceName: string;
  checkedAt: number;
  /** Jogos com emulador próprio em cada sistema (títulos). */
  exceptions: Record<string, { title: string; option: string }[]>;
  onChoose: (system: string, option: string) => void;
  onClearExceptions: (system: string) => void;
  onInstall: (m: Manifest) => void;
  onAccess: () => void;
  onClose: () => void;
  sound: (s: Sound) => void;
}) {
  const [sel, setSel] = useState(0);
  const [zone, setZone] = useState<"systems" | "options">("systems");
  const [opt, setOpt] = useState(0);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const optRows = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    rows.current[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  useEffect(() => {
    if (zone === "options") optRows.current[opt]?.scrollIntoView({ block: "nearest" });
  }, [zone, opt]);

  const def = systems[Math.min(sel, systems.length - 1)];
  const opts = def ? optionsFor(def) : [];
  const usable = opts.filter((o) => !installed || installedPackage(o.app, installed));
  const missing = missingApps(opts, installed);
  const chosen = def ? chosenOption(def, prefs).id : "";
  const health = systems.map((d) => healthOf(d, prefs, installed, bios));
  const issues = health.filter((h) => !h.ok && h.status !== "Em breve").length;
  const exc = def ? (exceptions[def.id] ?? []) : [];
  const biosFor = (o: EmuOption) => (def && bios ? biosCheck(def.id, o.app, bios.scan, bios.shared) : undefined);
  const chosenOpt = opts.find((o) => o.id === chosen);
  const chosenBios = chosenOpt ? biosFor(chosenOpt) : undefined;
  const soon = def?.launcher.kind === "soon";

  useInput((a: Action) => {
    if (!def) {
      if (a === "b") onClose();
      return;
    }
    if (zone === "systems") {
      if (a === "up" || a === "down") {
        const next = Math.max(0, Math.min(systems.length - 1, sel + (a === "up" ? -1 : 1)));
        if (next !== sel) sound("move");
        setSel(next);
      } else if ((a === "a" || a === "right") && usable.length && !soon) {
        sound("move");
        setZone("options");
        setOpt(Math.max(0, usable.findIndex((o) => o.id === chosen)));
      } else if (a === "y" && missing[0]) {
        sound("ok");
        onInstall(missing[0]);
      } else if (a === "b") {
        sound("back");
        onClose();
      }
      return;
    }
    if (a === "up" || a === "down") {
      const next = Math.max(0, Math.min(usable.length - 1, opt + (a === "up" ? -1 : 1)));
      if (next !== opt) sound("move");
      setOpt(next);
    } else if (a === "a" && usable[opt]) {
      sound("ok");
      onChoose(def.id, usable[opt].id);
    } else if (a === "y" && missing[0]) {
      sound("ok");
      onInstall(missing[0]);
    } else if (a === "x" && exc.length) {
      sound("back");
      onClearExceptions(def.id);
    } else if (a === "b" || a === "left") {
      sound("back");
      setZone("systems");
    }
  });

  const clock = new Date(checkedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="screen emus">
      <header className="emus-top">
        <button type="button" className="sq solid" onClick={onClose} aria-label="Voltar para as Configurações">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="emus-head">
          <h1>Emuladores</h1>
          <span>
            A escolha vale para este aparelho{deviceName ? ` (${deviceName})` : ""}. Verificado às {clock}.
          </span>
        </div>
        <span className={`emus-issues${issues ? "" : " ok"}`}>
          {issues === 0 ? "Tudo pronto" : `${issues} ${issues === 1 ? "sistema precisa" : "sistemas precisam"} de atenção`}
        </span>
      </header>

      <div className="emus-body">
        <div className="emus-left">
          <div className="emus-list">
            {systems.map((d, i) => (
              <button
                key={d.id}
                ref={(el) => {
                  rows.current[i] = el;
                }}
                type="button"
                aria-pressed={i === sel}
                className={`emus-row${i === sel ? " on" : ""}${i === sel && zone === "options" ? " dim" : ""}`}
                onClick={() => {
                  setSel(i);
                  setZone("systems");
                }}
              >
                <span className="s">{d.short}</span>
                <span className="c">{health[i].current}</span>
                <span className={`badge${health[i].ok ? " ok" : ""}`}>{health[i].status}</span>
              </button>
            ))}
          </div>
          {storageOk === false && (
            <div className="emus-perm">
              <span>Sem permissão para ler o cartão SD</span>
              <button type="button" onClick={onAccess}>
                Liberar acesso
              </button>
            </div>
          )}
        </div>

        {def && (
          <section className="emus-panel" aria-label="Emulador do sistema selecionado">
            <div className="emus-panel-head">
              <span className="eyebrow">Todos os jogos de</span>
              <h2>{def.name}</h2>
            </div>

            {soon ? (
              <p className="emus-warn">O {def.launcher.kind === "soon" ? def.launcher.emulator : ""} ainda não abre pelo Iserlohn. Por enquanto, abra pelo próprio emulador.</p>
            ) : (
              <div className="emus-opts" role="radiogroup" aria-label="Emuladores instalados">
                {usable.map((o, i) => (
                  <button
                    key={o.id}
                    ref={(el) => {
                      optRows.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={o.id === chosen}
                    className={`emu-opt${o.id === chosen ? " picked" : ""}${zone === "options" && opt === i ? " on" : ""}`}
                    onClick={() => onChoose(def.id, o.id)}
                  >
                    <Radio on={o.id === chosen} />
                    <span className="t">
                      <span className="n">{o.name}</span>
                      <span className="m">{[o.core ? "Núcleo do RetroArch" : installed ? "App instalado" : "", o.note, optBios(biosFor(o)), o.app.status === "a conferir" ? "abertura a conferir no Odin" : ""].filter(Boolean).join(" · ")}</span>
                    </span>
                    {o.recommended && <span className="badge">Recomendado</span>}
                  </button>
                ))}
                {usable.length === 0 && <p className="emus-warn">Nenhum emulador compatível está instalado. Instale um abaixo para poder escolher.</p>}
              </div>
            )}

            {missing.length > 0 && (
              <div className="emus-missing">
                <span className="k">Compatíveis, mas não instalados</span>
                {missing.map((m) => (
                  <div key={m.id} className="emus-miss">
                    <span>{m.name}</span>
                    <button type="button" onClick={() => onInstall(m)}>
                      Instalar
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="emus-facts">
              <span>
                <span className="k">BIOS</span>
                <span className={chosenBios?.state === "ok" ? "good" : chosenBios && ["missing", "copy"].includes(chosenBios.state) ? "warn" : ""}>
                  {!bios
                    ? "Procurando…"
                    : !chosenBios || chosenBios.state === "none"
                      ? `${chosenOpt?.name ?? "O emulador"} não precisa`
                      : chosenBios.state === "ok"
                        ? `${chosenBios.file} encontrada`
                        : chosenBios.state === "copy"
                          ? `${chosenBios.file} está em games/BIOS · copie para ${chosenBios.dir}`
                          : chosenBios.state === "missing"
                            ? `Faltando · coloque em ${chosenBios.dir}`
                            : `Não dá para ler a pasta do ${chosenOpt?.name}. Confira dentro dele`}
                </span>
              </span>
              <span>
                <span className="k">Exceções por jogo</span>
                <span>{exc.length === 0 ? "Nenhuma" : exc.length === 1 ? `${exc[0].title} usa ${exc[0].option}` : `${exc.length} jogos (${exc[0].title}, …)`}</span>
              </span>
            </div>
          </section>
        )}
      </div>

      <footer className="hints details-hints">
        <span className="hint">
          <span className="key round primary">A</span>
          Escolher
        </span>
        {missing.length > 0 && (
          <span className="hint">
            <span className="key round">Y</span>
            Instalar
          </span>
        )}
        {zone === "options" && exc.length > 0 && (
          <span className="hint">
            <span className="key round">X</span>
            Tirar as exceções
          </span>
        )}
        <span className="hint">
          <span className="key round">B</span>
          Voltar
        </span>
      </footer>
    </div>
  );
}

/** Tela 9b: com qual emulador abrir o jogo (na primeira vez do sistema, ou pelo "Trocar emulador"). */
export function EmuPicker({
  def,
  title,
  cover,
  prefs,
  rom,
  installed,
  mode,
  onConfirm,
  onInstall,
  onCancel,
  sound,
}: {
  def: SystemDef;
  title: string;
  cover?: string;
  prefs: EmuPrefs;
  rom: string;
  installed: Set<string> | null;
  /** `play`: escolhe e já abre; `change`: só troca (botão "Trocar emulador" dos Detalhes). */
  mode: "play" | "change";
  onConfirm: (option: string, scope: "system" | "game") => void;
  onInstall: (m: Manifest) => void;
  onCancel: () => void;
  sound: (s: Sound) => void;
}) {
  const opts = optionsFor(def);
  const usable = opts.filter((o) => !installed || installedPackage(o.app, installed));
  const missing = missingApps(opts, installed);
  const ch = chosenOption(def, prefs, rom);
  const [pick, setPick] = useState(() => Math.max(0, usable.findIndex((o) => o.id === ch.id)));
  const [scope, setScope] = useState<"system" | "game">(ch.perGame ? "game" : "system");
  // Linhas: opções, [faltando], escopo, botões.
  const [row, setRow] = useState<"opts" | "miss" | "scope" | "btns">("opts");
  const [btn, setBtn] = useState(0);
  type Row = "opts" | "miss" | "scope" | "btns";
  const order: Row[] = ["opts", ...(missing.length ? (["miss"] as Row[]) : []), "scope", "btns"];
  const chosen = usable[pick];
  const short = chosen ? (chosen.core ? chosen.name.replace("RetroArch · ", "") : chosen.name) : "";

  const confirm = () => {
    if (!chosen) return;
    sound("ok");
    onConfirm(chosen.id, scope);
  };

  useInput((a: Action) => {
    const ri = order.indexOf(row);
    if (a === "up" || a === "down") {
      if (row === "opts" && ((a === "up" && pick > 0) || (a === "down" && pick < usable.length - 1))) {
        sound("move");
        setPick(pick + (a === "up" ? -1 : 1));
        return;
      }
      const next = order[Math.max(0, Math.min(order.length - 1, ri + (a === "up" ? -1 : 1)))];
      if (next !== row) sound("move");
      setRow(next);
    } else if (a === "left" || a === "right") {
      if (row === "scope") {
        sound("move");
        setScope(a === "left" ? "system" : "game");
      } else if (row === "btns") {
        sound("move");
        setBtn(a === "left" ? 0 : 1);
      }
    } else if (a === "a") {
      if (row === "miss") onInstall(missing[0]);
      else if (row === "btns" && btn === 1) {
        sound("back");
        onCancel();
      } else confirm();
    } else if (a === "b") {
      sound("back");
      onCancel();
    }
  });

  return (
    <div className="emu-sheet-wrap">
      <div className="emu-sheet" role="dialog" aria-modal="true" aria-label={`Com qual emulador abrir ${title}?`}>
        <div className="emu-sheet-head">
          {cover ? <img src={api.fileUrl(cover)} alt="" /> : <span className="blank" aria-hidden="true" />}
          <div>
            <h1>Com qual emulador abrir {title}?</h1>
            <p>
              {mode === "play"
                ? `O ${def.name} ainda não tem emulador escolhido neste aparelho. Só aparecem os que estão instalados.`
                : `Hoje abre ${ch.perGame ? "só este jogo" : `todos os jogos de ${def.name}`} no ${launcherName(def, ch.id)}. Só aparecem os que estão instalados.`}
            </p>
          </div>
        </div>

        <div className="emus-opts" role="radiogroup" aria-label="Emuladores instalados">
          {usable.map((o, i) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={i === pick}
              className={`emu-opt big${i === pick ? " picked" : ""}${row === "opts" && i === pick ? " on" : ""}`}
              onClick={() => {
                setPick(i);
                setRow("opts");
              }}
            >
              <Radio on={i === pick} />
              <span className="t">
                <span className="n">{o.name}</span>
                <span className="m">{[o.core ? "Núcleo do RetroArch" : "App instalado", o.note].filter(Boolean).join(" · ")}</span>
              </span>
              {o.recommended && <span className="badge">Recomendado</span>}
            </button>
          ))}
          {usable.length === 0 && <p className="emus-warn">Nenhum emulador compatível está instalado.</p>}
        </div>

        {missing.length > 0 && (
          <div className={`emus-miss${row === "miss" ? " on" : ""}`}>
            <span>Não instalado: {missing.map((m) => m.name).join(", ")}</span>
            <button type="button" onClick={() => onInstall(missing[0])}>
              Instalar
            </button>
          </div>
        )}

        <div className="emu-scopes" role="radiogroup" aria-label="Onde gravar a escolha">
          {(
            [
              ["system", `Lembrar para todos os jogos de ${def.name}`],
              ["game", `Só para ${title}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={scope === id}
              className={`${scope === id ? "picked" : ""}${row === "scope" && scope === id ? " on" : ""}`}
              onClick={() => setScope(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="emu-sheet-actions">
          <button type="button" className={`btn-big primary${row === "btns" && btn === 0 ? " on" : ""}`} onClick={confirm} disabled={!chosen}>
            {row === "btns" && btn === 0 && <span className="isl-corners" aria-hidden="true" />}
            {mode === "play" && (
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M7 4.5v15l12-7.5z" />
              </svg>
            )}
            {mode === "play" ? `Jogar com ${short}` : `Usar ${short}`}
          </button>
          <button type="button" className={`btn-big${row === "btns" && btn === 1 ? " on" : ""}`} onClick={onCancel}>
            Cancelar
          </button>
          <span className="emu-sheet-note">Dá pra mudar depois nas Configurações</span>
        </div>
      </div>
    </div>
  );
}

const launcherName = (def: SystemDef, option: string) => {
  const l = launcherOf(def, option);
  return l.kind === "retroarch" ? `RetroArch com o núcleo ${optionsFor(def).find((o) => o.id === option)?.name.replace("RetroArch · ", "") ?? l.core}` : l.kind === "app" ? l.app.name : l.emulator;
};

/** Tela 9c: o emulador escolhido não está instalado. */
export function EmuMissing({
  def,
  title,
  cover,
  app,
  perGame,
  installed,
  onInstall,
  onUse,
  onBack,
  sound,
}: {
  def: SystemDef;
  title: string;
  cover?: string;
  app: Manifest;
  perGame: boolean;
  installed: Set<string> | null;
  onInstall: () => void;
  /** Usa outro emulador instalado (vira o padrão do sistema) e abre o jogo. */
  onUse: (option: string) => void;
  onBack: () => void;
  sound: (s: Sound) => void;
}) {
  const others = optionsFor(def).filter((o) => o.app.id !== app.id && installedPackage(o.app, installed));
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(0); // botões: 0 instalar, 1 outro, 2 voltar; 3+ lista
  const buttons = 3;

  useInput((a: Action) => {
    if (a === "left" || a === "right") {
      if (focus < buttons) {
        const next = Math.max(0, Math.min(buttons - 1, focus + (a === "left" ? -1 : 1)));
        if (next !== focus) sound("move");
        setFocus(next);
      }
    } else if (a === "down" && open && others.length) {
      const next = Math.min(buttons + others.length - 1, focus < buttons ? buttons : focus + 1);
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "up" && focus >= buttons) {
      sound("move");
      setFocus(focus === buttons ? 1 : focus - 1);
    } else if (a === "a") {
      if (focus === 0) {
        sound("ok");
        onInstall();
      } else if (focus === 1) {
        sound("move");
        setOpen(!open);
      } else if (focus === 2) {
        sound("back");
        onBack();
      } else {
        sound("ok");
        onUse(others[focus - buttons].id);
      }
    } else if (a === "b") {
      sound("back");
      onBack();
    }
  });

  return (
    <div className="screen emu-error">
      <div className="emu-error-body">
        {cover ? <img className="emu-error-cover" src={api.fileUrl(cover)} alt={`Capa de ${title}`} /> : <div className="emu-error-cover blank">{title}</div>}
        <div className="emu-error-col">
          <span className="emu-error-eyebrow">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l10 18H2z" />
              <path d="M12 10v5" />
              <path d="M12 18h.01" />
            </svg>
            Não deu para abrir {title}
          </span>
          <h1>O {app.name} não está instalado neste aparelho</h1>
          <p>
            {perGame ? `${title} está configurado` : `Os jogos de ${def.name} estão configurados`} para abrir no {app.name}, mas ele não aparece entre os apps instalados. Talvez tenha sido desinstalado, ou ainda não foi instalado.
          </p>
          <div className="emu-error-actions">
            <button type="button" className={`btn-big primary${focus === 0 ? " on" : ""}`} onClick={onInstall}>
              {focus === 0 && <span className="isl-corners" aria-hidden="true" />}
              Instalar {app.name}
            </button>
            <button type="button" className={`btn-big${focus === 1 ? " on" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open}>
              Escolher outro
            </button>
            <button type="button" className={`btn-big ghost${focus === 2 ? " on" : ""}`} onClick={onBack}>
              Voltar
            </button>
          </div>
          {open && (
            <div className="emu-error-others">
              <span className="k">Instalados e compatíveis com {def.name}</span>
              {others.length === 0 && <span className="emus-warn">Nenhum outro emulador compatível está instalado.</span>}
              {others.map((o, i) => (
                <button key={o.id} type="button" className={`emu-error-other${focus === buttons + i ? " on" : ""}`} onClick={() => onUse(o.id)}>
                  <span className="t">
                    <span className="n">{o.name}</span>
                    <span className="m">{o.core ? "Núcleo do RetroArch" : "App instalado"} · vira o padrão para todos os jogos de {def.name}</span>
                  </span>
                  <span className="go">Usar e jogar</span>
                </button>
              ))}
            </div>
          )}
          <p className="emu-error-note">Seus saves continuam neste aparelho. Nada foi perdido.</p>
        </div>
      </div>
    </div>
  );
}
