// A conta da lista de desejos com o servidor, sem rede nem tela, para dar para testar.
import type { Wish } from "./store";

/**
 * A lista do servidor com o que mudou aqui e ainda não subiu. Sem isto, um jogo posto na lista
 * enquanto a resposta estava a caminho sumia dela.
 */
export function mergeWishes(remote: Wish[], local: Wish[], waiting: Record<string, "add" | "remove">): Wish[] {
  const known = new Set(remote.map((w) => w.game.id));
  return [
    ...remote.filter((w) => waiting[w.game.id] !== "remove"),
    ...local.filter((w) => waiting[w.game.id] === "add" && !known.has(w.game.id)),
  ].sort((a, b) => b.addedAt - a.addedAt);
}
