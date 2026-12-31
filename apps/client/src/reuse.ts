// Compara a leitura nova da biblioteca com a que já está na tela.
import type * as api from "./api";

const equal = (a: unknown, b: unknown): boolean => {
  if (a === b || (a ?? null) === (b ?? null)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  for (const k in x) if (!equal(x[k], y[k])) return false;
  for (const k in y) if (!(k in x) && !equal(undefined, y[k])) return false;
  return true;
};

/**
 * Junta a leitura nova com a que já estava na tela: jogo e sistema iguais continuam sendo o mesmo
 * objeto, e sem nenhuma mudança volta a própria biblioteca antiga. `changed`: jogo com arte trocada
 * no mesmo caminho, que precisa aparecer como novo.
 */
export function reuse(old: api.SystemGames[] | null, fresh: api.SystemGames[], changed?: string): api.SystemGames[] {
  if (!old) return fresh;
  const before = new Map(old.map((sg) => [sg.id, sg]));
  const next = fresh.map((sg) => {
    const was = before.get(sg.id);
    if (!was) return sg;
    const byPath = new Map(was.games.map((g) => [g.path, g]));
    const games = sg.games.map((g) => {
      const o = byPath.get(g.path);
      return o && g.path !== changed && equal(o, g) ? o : g;
    });
    return games.length === was.games.length && games.every((g, i) => g === was.games[i]) ? was : { ...sg, games };
  });
  return next.length === old.length && next.every((sg, i) => sg === old[i]) ? old : next;
}
