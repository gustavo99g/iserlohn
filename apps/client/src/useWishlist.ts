// Lista de desejos da loja: guardada no aparelho e, com servidor, igual em todos os aparelhos.
import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "./api";
import * as store from "./store";
import { mergeWishes } from "./wishes";

export function useWishlist(opts: {
  library: api.SystemGames[] | null;
  /** O jogo do catálogo já está na biblioteca? */
  owned: (g: api.CatalogGame) => unknown;
  server: store.Server;
  cloudOff: boolean;
  active: boolean;
  flash: (msg: string) => void;
}) {
  const { library, owned, server, cloudOff, active, flash } = opts;
  const [wishes, setWishes] = useState(store.loadWishlist);
  const wished = useMemo(() => new Set(wishes.map((w) => w.game.id)), [wishes]);
  const syncWishes = useCallback(async () => {
    const c = store.syncCfg(store.loadPrefs());
    if (!c) return;
    try {
      const ops = store.loadWishOps();
      const local = store.loadWishlist();
      // Lê a fila de novo a cada baixa: a pessoa pode ter mudado a lista enquanto o servidor respondia.
      const done = (id: string, op: "add" | "remove") => {
        const now = store.loadWishOps();
        if (now[id] !== op) return;
        delete now[id];
        store.saveWishOps(now);
      };
      for (const [id, op] of Object.entries(ops)) {
        const item = local.find((w) => w.game.id === id)?.game ?? null;
        if (op === "remove" || item) {
          if (!(await api.wishlistSet(c, id, op === "add" ? item : null))) return;
        }
        done(id, op);
      }
      const remote = await api.wishlistGet(c);
      if (!remote) return;
      const merged = mergeWishes(
        remote.map((w) => ({ game: w.item, addedAt: w.added_at ? Date.parse(w.added_at) : Date.now() })),
        store.loadWishlist(),
        store.loadWishOps(),
      );
      store.saveWishlist(merged);
      setWishes(merged);
    } catch {
      // Erro do servidor: a lista local continua valendo e a fila espera a próxima.
    }
  }, []);
  useEffect(() => {
    if (active && server.url && !cloudOff) syncWishes();
  }, [active, server, cloudOff, syncWishes]);
  const toggleWish = (g: api.CatalogGame) => {
    const has = wished.has(g.id);
    const next = has ? wishes.filter((w) => w.game.id !== g.id) : [{ game: g, addedAt: Date.now() }, ...wishes];
    store.saveWishlist(next);
    setWishes(next);
    const ops = store.loadWishOps();
    ops[g.id] = has ? "remove" : "add";
    store.saveWishOps(ops);
    flash(has ? `${g.title} saiu da lista de desejos` : `${g.title} foi para a lista de desejos`);
    syncWishes();
  };

  // Desejo pronto pra jogar: a ROM de um jogo da lista apareceu na biblioteca. Avisa uma vez.
  useEffect(() => {
    if (!library) return;
    const ready = wishes.filter((w) => owned(w.game)).map((w) => w.game);
    const seen = new Set(store.loadWishReady());
    const fresh = ready.filter((g) => !seen.has(g.id));
    if (!fresh.length) {
      store.saveWishReady(ready.map((g) => g.id));
      return;
    }
    const names = fresh.map((g) => g.title);
    const t = window.setTimeout(() => {
      store.saveWishReady(ready.map((g) => g.id));
      flash(
        names.length === 1
          ? `${names[0]}, da sua lista de desejos, já está na biblioteca. Pronto pra jogar!`
          : `${names.length} jogos da lista de desejos já estão na biblioteca: ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`,
      );
    }, 1200);
    return () => window.clearTimeout(t);
    // Só quando a biblioteca ou a lista mudam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, wishes, owned]);
  return { wishes, wished, toggleWish };
}
