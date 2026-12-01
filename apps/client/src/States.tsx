// Abertura e estados vazios no visual do protótipo: "19a. Abertura" (artboard Abertura),
// "17a. Biblioteca vazia" (BibliotecaVazia) e "17b. Sistema sem jogos" (SistemaVazio).
// Sem servidor (0.5) e sem Explorar, os textos falam das pastas do aparelho.
import { useState } from "react";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

export const VERSION = "0.4";

const Logo = ({ size }: { size: number }) => <img src="/logo-simples.svg" width={size} height={size} alt="" aria-hidden="true" />;
const Key = ({ b, primary }: { b: string; primary?: boolean }) => <span className={`key round${primary ? " primary" : ""}`}>{b}</span>;

/** 19a: enquanto a primeira leitura da biblioteca não chega. */
export function Splash({ status, device }: { status: string; device: string }) {
  return (
    <div className="screen splash">
      <div className="splash-glow" aria-hidden="true" />
      <div className="splash-ring" aria-hidden="true" />
      <span className="splash-logo">
        <Logo size={120} />
      </span>
      <span className="splash-name">Iserlohn</span>
      <div className="splash-load">
        <span className="splash-bar">
          <span />
        </span>
        <span className="splash-status">{status}</span>
      </div>
      <span className="splash-version">
        v{VERSION} · {device}
      </span>
    </div>
  );
}

/** Botões grandes centrais com foco no controle (◀▶ escolhe, A confirma). */
function useButtons(actions: (() => void)[], sound: (s: Sound) => void, onBack?: () => void) {
  const [focus, setFocus] = useState(0);
  useInput((a: Action) => {
    if (a === "left" || a === "right") {
      const next = Math.max(0, Math.min(actions.length - 1, focus + (a === "left" ? -1 : 1)));
      if (next !== focus) sound("move");
      setFocus(next);
    } else if (a === "a") {
      sound("ok");
      actions[focus]?.();
    } else if (a === "b" && onBack) {
      sound("back");
      onBack();
    }
  });
  return focus;
}

function Buttons({ labels, actions, focus, small }: { labels: string[]; actions: (() => void)[]; focus: number; small?: boolean }) {
  return (
    <div className="empty-actions">
      {labels.map((label, i) => (
        <button key={label} type="button" className={`btn-big${i === 0 ? " primary" : ""}${focus === i ? " on" : ""}${small ? " small" : ""}`} onClick={actions[i]}>
          {focus === i && <span className="isl-corners" aria-hidden="true" />}
          {label}
        </button>
      ))}
    </div>
  );
}

/** 17a: nenhuma pasta tem jogos dos sistemas conhecidos. */
export function EmptyLibrary({
  folders,
  scanning,
  onRescan,
  onFolders,
  sound,
}: {
  folders: string[];
  scanning: boolean;
  onRescan: () => void;
  onFolders: () => void;
  sound: (s: Sound) => void;
}) {
  const actions = [onRescan, onFolders];
  const focus = useButtons(actions, sound);
  return (
    <div className="screen empty">
      <header className="topbar">
        <span className="brand">
          <Logo size={30} />
          Iserlohn
        </span>
        <nav className="tabs" aria-label="Seções">
          <span className="tab on">Biblioteca</span>
        </nav>
      </header>

      <div className="empty-body">
        <div className="empty-slots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <h1>Sua biblioteca está vazia</h1>
        <p>
          Coloque seus dumps numa pasta de jogos, com uma subpasta por sistema (<span className="mono-inline">snes</span>, <span className="mono-inline">psx</span>, <span className="mono-inline">gba</span>...), ou aponte outra pasta. Os sistemas aparecem aqui assim que tiverem o primeiro jogo.
        </p>
        <Buttons labels={[scanning ? "Lendo…" : "Ler as pastas de novo", "Adicionar uma pasta"]} actions={actions} focus={focus} />
        <span className="empty-note">
          {folders.length ? `Procurei em ${folders.join(" e ")}` : "Nenhuma pasta escolhida"} · 0 jogos
        </span>
      </div>

      <footer className="hints">
        <span className="hint">
          <Key b="A" primary />
          Abrir
        </span>
        <span className="hint">
          <span className="key">START</span>
          Configurações
        </span>
      </footer>
    </div>
  );
}

/** 17b: corpo da tela de jogos quando o sistema não tem nenhum jogo (o cabeçalho é o da grade). */
export function EmptySystem({ name, dir, onRescan, onFolders, sound }: { name: string; dir: string; onRescan: () => void; onFolders: () => void; sound: (s: Sound) => void }) {
  const actions = [onRescan, onFolders];
  const focus = useButtons(actions, sound);
  return (
    <div className="empty-body system">
      <span className="eyebrow">Mostrando os sistemas sem jogos</span>
      <h2>Nenhum jogo de {name} ainda</h2>
      <p>
        Os jogos aparecem aqui quando você coloca seus dumps em <span className="mono-inline">{dir}</span> e lê as pastas de novo.
      </p>
      <Buttons labels={["Ler as pastas de novo", "Escolher uma pasta"]} actions={actions} focus={focus} small />
    </div>
  );
}
