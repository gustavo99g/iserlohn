import { useEffect, useRef } from "react";

export type Action = "up" | "down" | "left" | "right" | "a" | "b" | "x" | "y" | "l1" | "r1" | "l2" | "r2" | "start" | "select";

// Gamepad API, mapeamento "standard" (o do Odin): 0=A 1=B 2=X 3=Y 4=L1 5=R1 6=L2 7=R2 8=Select 9=Start 12..15=direcional.
const PAD: Record<number, Action> = {
  0: "a", 1: "b", 2: "x", 3: "y", 4: "l1", 5: "r1", 6: "l2", 7: "r2", 8: "select", 9: "start",
  12: "up", 13: "down", 14: "left", 15: "right",
};
const BUTTONS = Object.entries(PAD).map(([i, a]) => [Number(i), a] as const);
const KEYS: Record<string, Action> = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  Enter: "a", " ": "a", Escape: "b", Backspace: "b",
  q: "l1", e: "r1", "1": "l2", "3": "r2", Tab: "select", s: "start", x: "x", y: "y",
};
const REPEATS = new Set<Action>(["up", "down", "left", "right"]);
const REPEAT_DELAY = 380;
const REPEAT_EVERY = 90;
// O direcional do Odin chega pelos dois caminhos (tecla e Gamepad API). Dentro desta janela, só vale o primeiro.
const DEDUPE_MS = 80;

const padConnected = () => [...(navigator.getGamepads?.() ?? [])].some((p) => p?.connected);

/** Junta teclado e controle num só fluxo de ações. O último `handler` passado é sempre o usado. */
export function useInput(handler: (a: Action) => void) {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    const last: Partial<Record<Action, { at: number; src: string }>> = {};
    const emit = (a: Action, src: string) => {
      const now = performance.now();
      const prev = last[a];
      if (prev && prev.src !== src && now - prev.at < DEDUPE_MS) return;
      last[a] = { at: now, src };
      ref.current(a);
    };

    const onKey = (e: KeyboardEvent) => {
      const a = KEYS[e.key];
      if (!a) return;
      if (e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      if (e.repeat && !REPEATS.has(a)) return;
      // Com um controle conectado, o direcional vem pela Gamepad API (com a nossa repetição).
      // As setas que a WebView também gera seriam um segundo passo.
      if (REPEATS.has(a) && padConnected()) return;
      emit(a, "key");
    };
    window.addEventListener("keydown", onKey);

    const held: Record<number, number> = {}; // botão -> próximo instante de repetição
    // Botões que já estavam apertados quando esta tela abriu (por exemplo, o Start que abriu as
    // configurações) só contam depois de soltos. Sem isso, a tela nova lê o mesmo aperto e fecha.
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      for (const [i] of BUTTONS) {
        if (pad.buttons[i]?.pressed) held[pad.index * 100 + i] = Infinity;
      }
    }
    let frame = 0;
    const tick = () => {
      const now = performance.now();
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        for (const [i, a] of BUTTONS) {
          const b = pad.buttons[i];
          const key = pad.index * 100 + i;
          if (b?.pressed) {
            if (held[key] === undefined) {
              held[key] = now + REPEAT_DELAY;
              emit(a, "pad");
            } else if (REPEATS.has(a) && now >= held[key]) {
              held[key] = now + REPEAT_EVERY;
              emit(a, "pad");
            }
          } else {
            delete held[key];
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("keydown", onKey);
      cancelAnimationFrame(frame);
    };
  }, []);
}
