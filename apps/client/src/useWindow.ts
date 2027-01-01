// Só as linhas perto da tela ficam montadas nas grades de jogos; o resto vira espaço em branco do
// mesmo tamanho. Com mil jogos num sistema, abrir a grade ou trocar de sistema montava mil botões.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { rowsAround, rowsInView } from "./rows";

/**
 * `index`: o item em foco, que está sempre montado quando muda. `list`: muda quando a lista é outra
 * (sistema, ordem). `size`: muda quando a altura dos itens pode mudar.
 * Todas as linhas têm a mesma altura, medida no primeiro item montado.
 */
export function useWindow({ count, cols, gap, index, list, size }: { count: number; cols: number; gap: number; index: number; list: string; size?: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState(0);
  /** Linhas que cabem na tela (chute alto até medir). */
  const [fits, setFits] = useState(5);
  const total = Math.ceil(count / cols);
  const at = Math.floor(index / cols);
  const [view, setView] = useState(() => ({ ...rowsAround(at, fits), at, list }));

  // O foco mudou para uma linha que não está montada (pulo de letra, sistema novo): monta em volta
  // dela já nesta passada.
  let { from, to } = view;
  if (view.at !== at || view.list !== list) {
    if (view.list !== list || at < from || at >= to) ({ from, to } = rowsAround(at, fits));
    setView({ from, to, at, list });
  }
  from = Math.min(from, Math.max(0, total - 1));
  to = Math.min(to, total);

  useLayoutEffect(() => {
    const first = grid.current?.children[0];
    if (!first || !scroller.current) return;
    const h = parseFloat(getComputedStyle(first).height);
    if (!h) return;
    setRow(h);
    setFits(Math.ceil(scroller.current.clientHeight / (h + gap)) + 1);
  }, [count > 0, size, cols, gap, list]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el || !row) return;
    const next = rowsInView(el.scrollTop, row + gap, fits);
    setView((v) => (v.from === next.from && v.to === next.to ? v : { ...v, ...next }));
  };

  useEffect(() => {
    grid.current?.children[index - from * cols]?.scrollIntoView({ block: "nearest" });
    // Na primeira linha, volta ao topo de verdade: encostada na borda, a moldura do foco ficava cortada.
    if (index < cols) scroller.current?.scrollTo(0, 0);
    // Só quando o foco, a lista ou a altura mudam: rolar com o dedo não puxa a tela de volta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, list, row]);

  // Margens, e não padding, para somar com o espaço que a grade já tem no fim.
  const style = { marginTop: from * (row + gap), marginBottom: (total - to) * (row + gap) };
  return { scroller, grid, onScroll, style, from: from * cols, to: Math.min(count, to * cols) };
}
