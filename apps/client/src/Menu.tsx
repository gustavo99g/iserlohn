// Menu pequeno sobre a tela (opções da lista de jogos): ▲▼ escolhe, ◀▶ ou A muda, B fecha.
import { useState } from "react";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

export type MenuRow = { label: string; value?: string; change?: (d: number) => void; act?: () => void };

export const cycle = <T,>(list: T[], cur: T, d: number) => list[(list.indexOf(cur) + d + list.length) % list.length];

export function Menu({ title, rows, onClose, sound }: { title: string; rows: MenuRow[]; onClose: () => void; sound: (s: Sound) => void }) {
  const [index, setIndex] = useState(0);
  const i = Math.min(index, rows.length - 1);

  useInput((a: Action) => {
    const row = rows[i];
    if (a === "up" || a === "down") {
      const next = Math.min(rows.length - 1, Math.max(0, i + (a === "up" ? -1 : 1)));
      if (next !== i) sound("move");
      setIndex(next);
    } else if ((a === "left" || a === "right") && row.change) {
      sound("move");
      row.change(a === "left" ? -1 : 1);
    } else if (a === "a") {
      sound("ok");
      if (row.act) row.act();
      else row.change?.(1);
    } else if (a === "b" || a === "select") {
      sound("back");
      onClose();
    }
  });

  return (
    <div className="menu" role="dialog" aria-label={title}>
      <span className="menu-title">{title}</span>
      {rows.map((r, n) => (
        <button key={r.label} type="button" className={`setting${n === i ? " on" : ""}`} onClick={() => (n === i ? (r.act ? r.act() : r.change?.(1)) : setIndex(n))}>
          {n === i && <span className="isl-corners" aria-hidden="true" />}
          <span className="setting-label">{r.label}</span>
          {r.value !== undefined && (
            <span className="setting-value">
              {r.change && "◀ "}
              {r.value}
              {r.change && " ▶"}
            </span>
          )}
        </button>
      ))}
      <footer className="hints">
        <span className="hint">
          <span className="key">◀ ▶</span>Mudar
        </span>
        <span className="hint">
          <span className="key round">B</span>Fechar
        </span>
      </footer>
    </div>
  );
}
