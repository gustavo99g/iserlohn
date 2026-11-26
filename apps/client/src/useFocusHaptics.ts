import { useEffect } from "react";
import { hapticTick, isAndroid } from "./api";

// Teclas que movem o foco: setas (o d-pad do Odin chega como setas na WebView) e Tab.
const NAV_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"]);

/**
 * Vibra de leve quando o foco muda de botão pelo controle, como o DroidDeck faz nas abas.
 * Toque na tela não vibra: só o foco que veio de uma tecla de navegação.
 */
export function useFocusHaptics(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !isAndroid) return;
    let lastNav = 0;
    const onKey = (e: KeyboardEvent) => {
      if (NAV_KEYS.has(e.key)) lastNav = performance.now();
    };
    const onFocus = () => {
      if (performance.now() - lastNav < 300) hapticTick().catch(() => {});
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
    };
  }, [enabled]);
}
