// Baixar artes: de todos os jogos que faltam (Configurações) e de um jogo só (Detalhes).
import { useRef, useState } from "react";
import * as api from "./api";
import { Entry, titleOf } from "./entries";
import type { ScrapeStatus } from "./Settings";
import type { Sound } from "./sound";
import * as store from "./store";

export function useScraper(opts: {
  library: api.SystemGames[] | null;
  keys: store.ScraperKeys;
  /** Lê a biblioteca de novo, para as artes aparecerem. */
  scan: () => void;
  refreshGame: (g: Entry) => void;
  flash: (msg: string) => void;
  sound: (s: Sound) => void;
}) {
  const { library, keys, scan, refreshGame, flash, sound } = opts;
  const [scrape, setScrape] = useState<ScrapeStatus | null>(null);
  // Lista "Jogos para revisar" (Configurações, Artes).
  const [reviewCount, setReviewCount] = useState(() => Object.keys(store.loadScrapeReview()).length);
  const stopScrape = useRef(false);

  /**
   * Scraper: passa pelos jogos sem capa ou sem print (e sem fanart e logo, se houver chave),
   * um por vez, e lê a biblioteca de novo no fim para as artes aparecerem.
   */
  const runScrape = async (retry: boolean) => {
    if (!library || scrape?.running) return;
    if (!api.isAndroid) return flash("O scraper só roda no aparelho por enquanto.");
    const sig = store.scraperSignature(keys);
    const extra = !!keys.steamgriddb || store.hasIgdb(keys);
    // Descrição, ano e gênero: só o IGDB traz (o RetroAchievements traz só o nome oficial).
    const metaOn = store.hasIgdb(keys);
    const missed = retry ? {} : store.loadScrapeMissed();
    const jobs = library.flatMap((sg) =>
      sg.games
        .map((g) => {
          const want: api.ScrapeRequest["want"] = [];
          if (!g.media.cover) want.push("cover");
          if (!g.media.screenshot) want.push("screenshot");
          if (extra && !g.media.fanart) want.push("fanart");
          if (extra && !g.media.marquee) want.push("marquee");
          if (metaOn && !g.meta?.desc) want.push("meta");
          return { g, system: sg.id, want };
        })
        .filter((j) => j.want.length && missed[j.g.path] !== sig),
    );
    if (!jobs.length) return flash(retry ? "Nenhum jogo está sem arte." : "Nada novo para baixar. Para procurar de novo os que faltaram, use Tentar de novo.");
    stopScrape.current = false;
    let got = 0;
    let error: string | undefined;
    const nextMissed = { ...store.loadScrapeMissed() };
    const review = store.loadScrapeReview();
    for (let i = 0; i < jobs.length; i++) {
      if (stopScrape.current) break;
      // Passa horas numa biblioteca grande: se o Android fechar o app no meio, não recomeça do zero.
      if (i && i % 25 === 0) {
        store.saveScrapeMissed(nextMissed);
        store.saveScrapeReview(review);
      }
      const { g, system, want } = jobs[i];
      setScrape({ running: true, done: i, total: jobs.length, current: titleOf(g), got });
      try {
        const r = await api.scrapeGame({
          system,
          stem: g.stem,
          romPath: g.path,
          title: titleOf(g),
          want,
          ...store.scraperAuth(keys),
        });
        got += r.got.length;
        // Com erro (sem rede, fonte fora do ar) não dá para dizer que ninguém tem: tenta na próxima.
        if (r.missed.length && !r.errors.length) nextMissed[g.path] = sig;
        else delete nextMissed[g.path];
        // Sem capa, ou com arte de uma busca que trouxe outro nome: vai para a lista de revisar.
        const hasCover = !!g.media.cover || r.got.some((x) => x.startsWith("cover:"));
        if (!hasCover && !r.errors.length) review[g.path] = { why: "missed", note: "Nenhuma fonte achou a capa", at: Date.now() };
        else if (r.unsure.length) review[g.path] = { why: "unsure", note: `Veio de uma busca pelo nome: ${r.unsure.join(" · ")}`, at: Date.now() };
        else if (hasCover && review[g.path]?.why === "missed") delete review[g.path];
        // Erro de credencial ou de cota: para logo, senão repete em todos os jogos.
        const fatal = r.errors.find((e) => /recusou|cota|limite/.test(e));
        if (fatal) {
          error = fatal;
          break;
        }
        if (r.errors.length) error = r.errors[r.errors.length - 1];
      } catch (e) {
        error = String(e);
      }
    }
    store.saveScrapeMissed(nextMissed);
    store.saveScrapeReview(review);
    setReviewCount(Object.keys(review).length);
    setScrape({ running: false, done: jobs.length, total: jobs.length, current: "", got, error, review: Object.keys(review).length });
    if (got) scan();
  };

  /** "Baixar artes" nos detalhes: procura todas as artes deste jogo, mesmo as que já existem. */
  const [scrapingOne, setScrapingOne] = useState("");
  const scrapeReq = (g: Entry, source: api.ScrapeSource, query: string, pick?: api.Candidate): api.ScrapeRequest => {
    const extra = !!keys.steamgriddb || store.hasIgdb(keys);
    return {
      system: g.system,
      stem: g.stem,
      romPath: g.path,
      title: titleOf(g),
      want: source || pick ? ["cover", "screenshot", "titlescreen", "fanart", "marquee", "meta"] : extra ? ["cover", "screenshot", "fanart", "marquee", "meta"] : ["cover", "screenshot", "meta"],
      ...store.scraperAuth(keys),
      source,
      query,
      pick: pick ?? null,
    };
  };
  /** Tela Capas: o que as fontes têm, e a troca da capa pela escolhida. */
  const coversOf = (g: Entry) =>
    api.isAndroid ? api.coverOptions(scrapeReq(g, "", "")) : Promise.reject("O scraper só roda no aparelho por enquanto.");
  const setCoverOf = async (g: Entry, c: api.CoverOption) => {
    try {
      await api.setCover(g.system, g.stem, c.url, c.name);
      flash(c.name && c.name !== titleOf(g) ? `Capa trocada · agora se chama ${c.name}` : `${titleOf(g)}: capa trocada`);
      refreshGame(g);
      return true;
    } catch (e) {
      flash(`Não trocou a capa: ${e}`);
      return false;
    }
  };
  /** Busca por nome para a lista de resultados dos Detalhes. */
  const findOne = (g: Entry, source: api.ScrapeSource, query: string) =>
    api.isAndroid ? api.scrapeSearch(scrapeReq(g, source, query)) : Promise.reject("O scraper só roda no aparelho por enquanto.");
  const scrapeOne = async (g: Entry, source: api.ScrapeSource, query: string, pick?: api.Candidate): Promise<boolean> => {
    if (scrapingOne) return false;
    if (!api.isAndroid) {
      flash("O scraper só roda no aparelho por enquanto.");
      return false;
    }
    const extra = !!keys.steamgriddb || store.hasIgdb(keys);
    setScrapingOne(g.path);
    sound("ok");
    try {
      const r = await api.scrapeGame(scrapeReq(g, source, query, pick));
      const names: Record<string, string> = { cover: "capa", screenshot: "print", fanart: "fanart", marquee: "logo", titlescreen: "tela de título", meta: "descrição" };
      const got = r.got.map((x) => names[x.split(":")[0]] ?? x);
      if (got.length) {
        flash(`${titleOf(g)}: ${got.join(", ")} baixad${got.length > 1 ? "os" : "o"}`);
        // Baixou por escolha da pessoa: sai da lista de revisar.
        const review = store.loadScrapeReview();
        if (review[g.path]) {
          delete review[g.path];
          store.saveScrapeReview(review);
          setReviewCount(Object.keys(review).length);
        }
        refreshGame(g);
        return true;
      }
      flash(r.errors[0] ? `Não baixou: ${r.errors[0]}` : `Nenhuma fonte tem artes de ${titleOf(g)}${extra ? "" : ". Com a chave do SteamGridDB, dá para buscar fanart e logo"}`);
    } catch (e) {
      flash(`Não baixou: ${e}`);
    } finally {
      setScrapingOne("");
    }
    return false;
  };

  return { scrape, reviewCount, setReviewCount, stopScrape, runScrape, scrapingOne, scrapeOne, findOne, coversOf, setCoverOf };
}
