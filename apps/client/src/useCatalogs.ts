// Catálogo da loja: monta (ou lê do cache) o de cada plataforma, um de cada vez.
import { useCallback, useRef, useState } from "react";
import * as api from "./api";
import * as store from "./store";

export function useCatalogs(keys: store.ScraperKeys, flash: (msg: string) => void) {
  const [catalogs, setCatalogs] = useState<Record<string, api.Catalog>>({});
  const [catLoading, setCatLoading] = useState<string[]>([]);
  const catRequested = useRef(new Set<string>());
  const catQueue = useRef<string[]>([]);
  const catBusy = useRef(false);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  /** Monta (ou lê do cache) o catálogo de uma plataforma. Um de cada vez, para não pesar no aparelho. */
  const loadCatalog = useCallback((system: string) => {
    if (catRequested.current.has(system)) return;
    catRequested.current.add(system);
    catQueue.current.push(system);
    setCatLoading((l) => [...l, system]);
    if (catBusy.current) return;
    catBusy.current = true;
    (async () => {
      while (catQueue.current.length) {
        const s = catQueue.current[0];
        const k = keysRef.current;
        try {
          const c = await api.catalog(s, store.hasIgdb(k) ? k.igdb : null);
          setCatalogs((m) => ({ ...m, [s]: c }));
        } catch {
          // Sem rede: tenta de novo na próxima vez que o Explorar abrir.
          catRequested.current.delete(s);
        }
        catQueue.current.shift();
        setCatLoading((l) => l.filter((x) => x !== s));
      }
      catBusy.current = false;
    })();
  }, []);
  /** Configurações, Loja: monta de novo o catálogo de cada plataforma já carregada. */
  const [catRefreshing, setCatRefreshing] = useState<string[]>([]);
  const refreshCatalogs = async () => {
    const list = Object.keys(catalogs);
    if (!list.length) return flash("Abra o Explorar uma vez para montar o catálogo.");
    setCatRefreshing(list);
    let failed = 0;
    for (const s of list) {
      const k = keysRef.current;
      try {
        const c = await api.catalog(s, store.hasIgdb(k) ? k.igdb : null, true);
        setCatalogs((m) => ({ ...m, [s]: c }));
      } catch {
        failed++;
      }
      setCatRefreshing((l) => l.filter((x) => x !== s));
    }
    flash(failed ? `Catálogo atualizado, menos ${failed} ${failed === 1 ? "plataforma" : "plataformas"} (sem rede?)` : "Catálogo atualizado");
  };
  return { catalogs, catLoading, loadCatalog, catRefreshing, refreshCatalogs };
}
