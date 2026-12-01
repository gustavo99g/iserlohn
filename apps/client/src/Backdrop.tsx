import { useEffect, useState } from "react";
import * as api from "./api";

const BACKDROP_W = 960;
const BACKDROP_DELAY = 220;

/**
 * Fundo em tela cheia. Usa a miniatura de 960 px (a WebView do Odin tem 960x540, então não perde nada)
 * em vez da imagem original, e só troca depois que o foco para um instante: decodificar um fanart
 * grande a cada passo do direcional pesava, ainda mais transmitindo a tela.
 * Imagem pequena (print de 256 px, fanart fraco) vira uma miniatura de 480 px já desfocada pelo Rust:
 * esticada, fica suave sem o desfoque em tela cheia (caro para a GPU). A de 96 px esticada mostrava
 * blocos na WebView do Odin. `sharp` é a largura mínima para ficar nítida:
 * menor que isso, a imagem esticada mostraria os pixels.
 */
export function Backdrop({ path, className = "bg", sharp = 1100 }: { path?: string; className?: string; sharp?: number }) {
  const [shown, setShown] = useState<{ src: string; soft: boolean } | null>(null);
  // A URL muda quando o arquivo é trocado no mesmo caminho (scrape, capa nova): refaz o fundo.
  const url = api.fileUrl(path);
  useEffect(() => {
    if (!path) return setShown(null);
    let dead = false;
    const t = window.setTimeout(async () => {
      try {
        const big = await api.thumbnail(path, BACKDROP_W);
        const soft = big.width > 0 && big.width < sharp;
        const pick = soft ? await api.thumbnail(path, 480, true) : big;
        if (!dead) setShown({ src: api.fileUrl(pick.path)!, soft });
      } catch {
        if (!dead) setShown({ src: api.fileUrl(path)!, soft: false });
      }
    }, BACKDROP_DELAY);
    return () => {
      dead = true;
      window.clearTimeout(t);
    };
  }, [path, url, sharp]);
  if (!shown) return null;
  return <img className={`${className}${shown.soft ? " soft" : ""}`} src={shown.src} alt="" aria-hidden="true" />;
}
