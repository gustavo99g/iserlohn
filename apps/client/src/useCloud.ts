// O que o servidor guarda, se ele responde e a fila de saves de sessões sem rede.
import { useCallback, useEffect, useState } from "react";
import * as api from "./api";
import * as store from "./store";

export function useCloud(server: store.Server, active: boolean) {
  /** Hashes em uso no servidor. */
  const [cloud, setCloud] = useState<Set<string> | null>(null);
  const [cloudOff, setCloudOff] = useState(false);
  // O servidor respondeu, mas recusou o token: tentar de novo não resolve, é preciso trocar.
  const [wrongToken, setWrongToken] = useState(false);
  const [pending, setPending] = useState(() => store.loadPending().length);
  /** Pergunta ao servidor o que ele guarda: os selos "na nuvem" e o aviso de servidor fora (17c). */
  const refreshCloud = useCallback(() => {
    const c = store.syncCfg(store.loadPrefs());
    if (!c) {
      setCloud(null);
      setCloudOff(false);
      return Promise.resolve();
    }
    return api
      .syncOverview(c)
      .then(async (v) => {
        setCloud(v ? new Set(v.map((x) => x.hash)) : null);
        setCloudOff(!v);
        setWrongToken(false);
        if (!v) return;
        // O servidor voltou: envia o que ficou na fila no fim das sessões sem rede.
        let sent = false;
        for (const p of store.loadPending()) {
          const r = await api.syncAfter(c, p.game, p.since).catch(() => null);
          if (r && !r.offline) {
            store.removePending(p.game.romPath);
            sent = true;
          }
        }
        setPending(store.loadPending().length);
        if (sent) api.syncOverview(c).then((v2) => v2 && setCloud(new Set(v2.map((x) => x.hash)))).catch(() => {});
      })
      .catch((e) => {
        setCloudOff(true);
        setWrongToken(api.isWrongToken(e));
      });
  }, []);
  // Servidor fora (17c): tenta de novo a cada 20 s enquanto o app está na frente.
  useEffect(() => {
    if (!cloudOff || !active) return;
    const t = window.setInterval(refreshCloud, 20000);
    return () => window.clearInterval(t);
  }, [cloudOff, active, refreshCloud]);
  useEffect(() => {
    if (active) refreshCloud();
  }, [active, refreshCloud, server]);
  return { cloud, cloudOff, wrongToken, pending, refreshCloud };
}
