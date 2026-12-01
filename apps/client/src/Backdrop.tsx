import { useEffect, useState } from "react";
import * as api from "./api";

const BACKDROP_W = 960;
const BACKDROP_DELAY = 220;

/**
 * Fundo em tela cheia. Usa a miniatura de 960 px (a WebView do Odin tem 960x540, então não perde nada)
 * em vez da imagem original, e só troca depois que o foco para um instante: decodificar um fanart
 * grande a cada passo do direcional pesava, ainda mais transmitindo a tela.
 * Só a imagem bem pequena (print de 256 a 320 px) vira uma miniatura de 480 px levemente desfocada
 * pelo Rust, para não mostrar os pixels esticada. A partir de 480 px a imagem já fica boa esticada
 * e vai nítida, como nos Detalhes. (Antes o corte era 1100 px, e um fanart de 1000 px virava um
 * borrão no carrossel e na grade.) `sharp` é a largura mínima para ficar nítida:
 * menor que isso, a imagem esticada mostraria os pixels.
 */
export function Backdrop({ path, className = "bg", sharp = 480 }: { path?: string; className?: string; sharp?: number }) {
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
