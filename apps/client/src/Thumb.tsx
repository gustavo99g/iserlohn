// Miniaturas das capas, geradas no Rust e guardadas em cache (para a grade não decodificar imagens grandes).
import { useEffect, useRef, useState } from "react";
import * as api from "./api";

const thumbs = new Map<string, api.Thumb>();
/** Com a versão do arquivo: capa trocada no mesmo caminho pede outra miniatura. */
const keyOf = (path: string, width: number) => `${path}@${width}@${api.fileVersion(path)}`;

/** Gera a miniatura sem mostrar (usada para preparar por trás). */
export async function warmThumb(path: string, width: number) {
  const key = keyOf(path, width);
  if (thumbs.has(key)) return;
  try {
    thumbs.set(key, await api.thumbnail(path, width));
  } catch {
    // imagem com problema: a grade mostra a original
  }
}

/**
 * Imagem do aparelho mostrada pela miniatura em cache. Só pede a miniatura quando chega perto da tela.
 * Se a miniatura falhar (ou fora do Android), mostra a imagem original.
 */
export function Thumb({ path, width, alt, eager, onSize }: { path: string; width: number; alt: string; eager?: boolean; onSize?: (t: api.Thumb) => void }) {
  const key = keyOf(path, width);
  const [thumb, setThumb] = useState(() => thumbs.get(key));
  const ref = useRef<HTMLImageElement>(null);
  const sizeRef = useRef(onSize);
  sizeRef.current = onSize;

  useEffect(() => {
    const known = thumbs.get(key);
    setThumb(known);
    if (known) return sizeRef.current?.(known);
    let dead = false;
    const load = () =>
      api
        .thumbnail(path, width)
        .then((t) => {
          thumbs.set(key, t);
          if (dead) return;
          setThumb(t);
          sizeRef.current?.(t);
        })
        .catch(() => !dead && setThumb({ path, width: 0, height: 0 }));
    if (eager || !ref.current) {
      load();
      return () => void (dead = true);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        load();
      },
      { rootMargin: "400px" },
    );
    io.observe(ref.current);
    return () => {
      dead = true;
      io.disconnect();
    };
  }, [key, path, width, eager]);

  return <img ref={ref} src={thumb ? api.fileUrl(thumb.path) : undefined} alt={alt} className={thumb ? "" : "loading"} />;
}
