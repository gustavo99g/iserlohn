// Peças comuns das telas: o palco de 1280x720, as dicas de botão e os ícones.
import { useEffect, useState } from "react";
import * as store from "./store";

/**
 * As telas são desenhadas em 1280x720, como no protótipo, e escaladas para a tela do aparelho.
 * No Odin 3 (1920x1080 com densidade 2) a WebView tem 960x540, e tudo fica proporcional.
 */
export function Stage({ children }: { children: React.ReactNode }) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1280, window.innerHeight / 720));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div className="stage-wrap">
      <div className="stage" style={{ transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

export function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="message">
      <span className="eyebrow">Iserlohn</span>
      <h1>{title}</h1>
      <div>{children}</div>
    </main>
  );
}

export function FolderForm({ folders, onSave }: { folders: store.Folders; onSave: (f: store.Folders) => void }) {
  const [f, setF] = useState(folders);
  return (
    <div>
      <label>
        Pasta das ROMs <input value={f.romsDir} onChange={(e) => setF({ ...f, romsDir: e.target.value })} />
      </label>
      <label>
        Mídias do ES-DE <input value={f.mediaDir} onChange={(e) => setF({ ...f, mediaDir: e.target.value })} />
      </label>
      <button className="primary" onClick={() => onSave(f)}>
        Ler de novo
      </button>
    </div>
  );
}

/** O símbolo do Iserlohn: versão simples (anel, direcional e ponto âmbar), feita para tamanhos pequenos. */
export function Logo({ size = 30 }: { size?: number }) {
  return <img src="/logo-simples.svg" width={size} height={size} alt="" aria-hidden="true" />;
}

export const Corners = () => <span className="isl-corners" aria-hidden="true" />;

export function Hint({ b, round, primary, children }: { b: string; round?: boolean; primary?: boolean; children: React.ReactNode }) {
  return (
    <span className="hint">
      <span className={`key${round ? " round" : ""}${primary ? " primary" : ""}`}>{b}</span>
      {children}
    </span>
  );
}

export const Chevron = ({ dir }: { dir: "left" | "right" }) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
  </svg>
);

export const Star = ({ size = 16 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" />
  </svg>
);

// Teclado na tela: no Odin ele cobre a metade de baixo e a WebView não encolhe. Enquanto um campo de
// texto tem o foco, as janelas sobem para a metade de cima (classe "typing") e o campo rola para a vista.
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) return;
    document.body.classList.add("typing");
    const el = e.target;
    setTimeout(() => el.scrollIntoView({ block: "nearest" }), 50);
  });
  document.addEventListener("focusout", () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (!(a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement)) document.body.classList.remove("typing");
    }, 0);
  });
}
