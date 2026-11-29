// Sons curtos de navegação, gerados na hora (sem arquivos de áudio).
let ctx: AudioContext | undefined;

type Tone = [freq: number, seconds: number];
const SOUNDS: Record<"move" | "ok" | "back" | "fav", Tone[]> = {
  move: [[1500, 0.03]],
  ok: [[880, 0.05], [1320, 0.08]],
  back: [[700, 0.05], [470, 0.08]],
  fav: [[1320, 0.05], [1760, 0.1]],
};
export type Sound = keyof typeof SOUNDS;

export function playSound(kind: Sound) {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    let at = ctx.currentTime + 0.005;
    for (const [freq, dur] of SOUNDS[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.09, at + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + dur + 0.02);
      at += dur * 0.85;
    }
  } catch {
    // sem áudio: segue em silêncio
  }
}
