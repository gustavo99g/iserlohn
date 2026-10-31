import { useEffect, useState } from "react";
import { onGamepadKey } from "./api";

type Line = { at: number; text: string };

/**
 * Mostra de onde chega cada botão: Gamepad API, teclado da WebView ou plugin Kotlin.
 * No Odin, aperte todos os botões e veja qual coluna acende.
 */
export function GamepadTester() {
  const [pads, setPads] = useState<string[]>([]);
  const [log, setLog] = useState<Line[]>([]);

  const push = (text: string) =>
    setLog((l) => [{ at: Date.now(), text }, ...l].slice(0, 12));

  // 1) Gamepad API: precisa ler o estado a cada frame.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const lines: string[] = [];
      for (const pad of navigator.getGamepads()) {
        if (!pad) continue;
        const pressed = pad.buttons
          .map((b, i) => (b.pressed ? i : -1))
          .filter((i) => i >= 0);
        const axes = pad.axes.map((a) => a.toFixed(1)).join(" ");
        lines.push(`${pad.id} | botões: [${pressed.join(", ")}] | eixos: ${axes}`);
      }
      setPads(lines);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // 2) Teclado: alguns botões chegam na WebView como teclas.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => push(`teclado: ${e.type} key=${e.key} code=${e.code}`);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, []);

  // 3) Plugin Kotlin: plano B, repassa KEYCODE_BUTTON_*.
  useEffect(() => {
    const listener = onGamepadKey((k) => push(`plugin: ${k.action} ${k.name} (${k.keyCode})`));
    return () => {
      listener.then((l) => l.unregister()).catch(() => {});
    };
  }, []);

  return (
    <section>
      <h2>Controle</h2>
      <p className="muted">Gamepad API (atualiza a cada frame):</p>
      {pads.length === 0 ? <p>Nenhum controle detectado ainda. Aperte um botão.</p> : null}
      {pads.map((p) => (
        <pre key={p}>{p}</pre>
      ))}
      <p className="muted">Eventos (mais novos primeiro):</p>
      <pre>{log.map((l) => l.text).join("\n") || "nada ainda"}</pre>
    </section>
  );
}
