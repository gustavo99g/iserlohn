// Materiais extras de um jogo (manual, artes da caixa, guias), em tela cheia, navegando pelo controle.
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import * as api from "./api";

export type Viewer = { i: number; page: number; pages: number };

/** Área útil da página, nas medidas da tela desenhada (1280x720). */
const BOX = { w: 1200, h: 560 };

export function Extras({
  title,
  extras,
  viewer,
  onPages,
}: {
  title: string;
  extras: api.Extra[];
  viewer: Viewer;
  onPages: (n: number) => void;
}) {
  const x = extras[viewer.i];
  const pdf = x.kind === "pdf";
  return (
    <div className="extras">
      <header className="extras-top">
        <span className="extras-title">{title}</span>
        <span className="extras-label">{x.label}</span>
        <span className="dim right">
          {pdf && viewer.pages > 0 && `Página ${viewer.page + 1} de ${viewer.pages} · `}
          {viewer.i + 1} de {extras.length}
        </span>
      </header>
      <div className="extras-body">
        {pdf ? (
          <PdfPage key={x.path} path={x.path} page={viewer.page} onPages={onPages} />
        ) : (
          <img key={x.path} src={api.fileUrl(x.path)} alt={x.label} />
        )}
      </div>
      <footer className="hints">
        {extras.length > 1 && <Key b="◀ ▶">Trocar material</Key>}
        {pdf && <Key b="▲ ▼">Virar página</Key>}
        {pdf && <Key b="L1 R1">10 páginas</Key>}
        <Key b="B" round>
          Fechar
        </Key>
      </footer>
    </div>
  );
}

function Key({ b, round, children }: { b: string; round?: boolean; children: React.ReactNode }) {
  return (
    <span className="hint">
      <span className={`key${round ? " round" : ""}`}>{b}</span>
      {children}
    </span>
  );
}

// O pdf.js só é baixado quando alguém abre um PDF.
let pdfjs: Promise<typeof import("pdfjs-dist")> | undefined;
const loadPdfjs = () =>
  (pdfjs ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  }));

function PdfPage({ path, page, onPages }: { path: string; page: number; onPages: (n: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const pagesRef = useRef(onPages);
  pagesRef.current = onPages;

  useEffect(() => {
    let dead = false;
    let opened: PDFDocumentProxy | undefined;
    loadPdfjs()
      .then((lib) => lib.getDocument({ url: api.fileUrl(path)! }).promise)
      .then((d) => {
        opened = d;
        if (dead) return void d.destroy();
        pagesRef.current(d.numPages);
        setDoc(d);
      })
      .catch((e) => !dead && setError(String(e)));
    return () => {
      dead = true;
      opened?.destroy();
    };
  }, [path]);

  useEffect(() => {
    if (!doc) return;
    let dead = false;
    let task: RenderTask | undefined;
    doc.getPage(page + 1).then((p) => {
      const c = canvas.current;
      if (dead || !c) return;
      const base = p.getViewport({ scale: 1 });
      const fit = Math.min(BOX.w / base.width, BOX.h / base.height);
      // Desenha com o dobro de pixels para o texto ficar nítido na tela do Odin.
      const vp = p.getViewport({ scale: fit * 2 });
      c.width = vp.width;
      c.height = vp.height;
      c.style.width = `${vp.width / 2}px`;
      c.style.height = `${vp.height / 2}px`;
      task = p.render({ canvasContext: c.getContext("2d")!, viewport: vp });
      task.promise.catch(() => {});
    });
    return () => {
      dead = true;
      task?.cancel();
    };
  }, [doc, page]);

  if (error) return <span className="dim">Não consegui abrir o PDF: {error}</span>;
  return (
    <>
      {!doc && <span className="dim">Abrindo o PDF...</span>}
      <canvas ref={canvas} hidden={!doc} />
    </>
  );
}
