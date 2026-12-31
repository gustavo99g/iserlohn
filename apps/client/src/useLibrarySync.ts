// Mantém favoritos, coleções e tempo de jogo iguais aos do servidor (as contas estão no libsync.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import * as store from "./store";
import { Plays, allPlays, apply, learn, samePlays, stage, toSend } from "./libsync";

/** `online`: há servidor configurado, ele responde e o app está na frente. */
export function useLibrarySync(opts: {
  library: api.SystemGames[] | null;
  online: boolean;
  favs: Set<string>;
  collections: store.Collection[];
  plays: Plays;
  onFavs: (f: Set<string>) => void;
  onCollections: (c: store.Collection[]) => void;
}): Plays {
  const { library, online, favs, collections, plays } = opts;
  const ref = useRef(opts);
  ref.current = opts;
  const [shared, setShared] = useState(store.loadShared);
  const busy = useRef(false);
  const again = useRef<null | "push" | "pull">(null);
  const present = useMemo(() => new Set((library ?? []).flatMap((sg) => sg.games.map((g) => g.path))), [library]);
  const presentRef = useRef(present);
  presentRef.current = present;

  // O localStorage é a verdade: favoritos, coleções e tempo são gravados nele na hora da mudança.
  const run = useCallback(async (pull: boolean) => {
    const cfg = store.syncCfg(store.loadPrefs());
    const lib = ref.current.library;
    if (!cfg || !lib) return;
    if (busy.current) {
      if (pull || !again.current) again.current = pull ? "pull" : "push";
      return;
    }
    busy.current = true;
    const device = store.deviceId();
    const read = () => ({ favs: [...store.loadFavs()], collections: store.loadCollections(), plays: store.loadPlays(), shared: store.loadShared() });
    const save = (before: ReturnType<typeof read>, r: ReturnType<typeof apply>) => {
      if (r.local.favs !== before.favs) {
        const next = new Set(r.local.favs);
        store.saveFavs(next);
        ref.current.onFavs(next);
      }
      if (r.local.collections !== before.collections) {
        store.saveCollections(r.local.collections);
        ref.current.onCollections(r.local.collections);
      }
      // Só grava o que mudou: o normal é o servidor não ter nada novo.
      if (r.shared !== before.shared) {
        store.saveShared(r.shared);
        setShared(r.shared);
      }
    };
    try {
      const paths = store.loadShared().paths;
      const fresh = lib.flatMap((sg) => sg.games.filter((g) => !(g.path in paths)).map((g): [string, string] => [sg.id, g.path]));
      const keys = fresh.length ? await api.gameKeys(fresh) : [];
      const now = read();
      const known = learn(now, now.shared, Object.fromEntries(fresh.map(([, p], i) => [p, keys[i]])), presentRef.current);
      // Anota a hora das mudanças mesmo sem rede: quando o servidor voltar, a mais nova ganha.
      const staged = stage(known.local, known.shared, presentRef.current, device, Date.now());
      save(now, { local: known.local, shared: staged });
      const sent = toSend(staged);
      if (!ref.current.online || (!sent.length && !pull)) return;
      const answer = await api.librarySync(cfg, sent);
      if (!answer) return;
      const after = read();
      const done = apply(after, after.shared, sent, answer, presentRef.current, device, Date.now());
      save(after, done);
      // Servidor novo ou restaurado de um backup: ele não tem o que este aparelho já tinha enviado.
      if (pull && toSend(stage(done.local, done.shared, presentRef.current, device, Date.now())).length) again.current ??= "push";
    } catch {
      // Erro do servidor: o que mudou continua anotado e vai na próxima.
    } finally {
      busy.current = false;
      const next = again.current;
      again.current = null;
      if (next) run(next === "pull");
    }
  }, []);

  // Busca o que mudou nos outros aparelhos ao abrir, ao voltar para a frente e com o servidor de volta.
  useEffect(() => {
    if (library) run(true);
  }, [library, online, run]);
  // Manda o que mudou aqui, juntando mudanças seguidas.
  useEffect(() => {
    const t = window.setTimeout(() => run(false), 1500);
    return () => window.clearTimeout(t);
  }, [favs, collections, plays, run]);

  // Somar de novo e dar no mesmo não redesenha nada: volta o objeto da vez passada.
  const last = useRef(plays);
  return useMemo(() => {
    const next = store.loadServer().url ? allPlays(plays, shared, store.deviceId(), present) : plays;
    return samePlays(last.current, next) ? last.current : (last.current = next);
  }, [plays, shared, present]);
}
