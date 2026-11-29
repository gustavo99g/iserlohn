import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import { Debug } from "./Debug";
import { SYSTEMS, SystemDef, displayTitle, launcherLabel, systemById, tagsOf } from "./systems";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import "./App.css";
import "./Library.css";


/** Um jogo já com o sistema, para a lista "Jogados recentemente" misturar consoles. */
type Entry = api.Game & { system: string };
type Shelf = { id: string; name: string; subtitle: string; def?: SystemDef; games: Entry[] };

const RECENT = "recent";

/** Nome do jogo: o do gamelist do ES-DE, se houver; senão, o nome do arquivo limpo. */
const titleOf = (g: api.Game) => g.meta?.name ?? displayTitle(g.stem);
const COLS = 5;

export default function App() {
  const [debug, setDebug] = useState(false);
  const [folders, setFolders] = useState(store.loadFolders);
  const [access, setAccess] = useState<boolean | null>(api.isAndroid ? null : true);
  const [library, setLibrary] = useState<api.SystemGames[] | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [plays, setPlays] = useState(store.loadPlays);
  const [nav, setNav] = useState(store.loadNav);

  useEffect(() => store.saveNav(nav), [nav]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? "" : t)), 3500);
  };

  // 1) "Acesso a todos os arquivos": confere ao abrir e sempre que o app volta para a frente.
  useEffect(() => {
    if (!api.isAndroid) return;
    const check = () => api.storageAccess(false).then(setAccess).catch(() => setAccess(false));
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);

  // 2) Pasta de ROMs: na primeira vez, procura o cartão SD e usa <SD>/games.
  useEffect(() => {
    if (!access || folders.romsDir) return;
    if (!api.isAndroid) return;
    api
      .listVolumes()
      .then((vols) => {
        const sd = vols.find((v) => v.removable && v.path);
        if (!sd) return setError("Não achei o cartão SD. Confira se ele está montado.");
        const next = { ...folders, romsDir: `${sd.path}/games` };
        store.saveFolders(next);
        setFolders(next);
      })
      .catch((e) => setError(String(e)));
  }, [access, folders]);

  // 3) Varre a biblioteca.
  const scan = useCallback(() => {
    if (!folders.romsDir) return;
    setError("");
    api
      .scanLibrary(
        folders.romsDir,
        folders.mediaDir,
        SYSTEMS.map((s) => ({ id: s.id, extensions: s.extensions })),
      )
      .then(setLibrary)
      .catch((e) => setError(String(e)));
  }, [folders]);
  useEffect(() => {
    if (access) scan();
  }, [access, scan]);

  // 4) Volta do emulador: registra a sessão do jogo que estava rodando.
  useEffect(() => {
    if (!api.isAndroid) return;
    const listener = api.onGameExited((e) => {
      const running = store.takeRunning();
      if (!running || running.path !== e.romPath) return;
      setPlays(store.recordSession(running.path, running.system, e.durationMs, e.endedAt));
    });
    return () => {
      listener.then((l) => l.unregister()).catch(() => {});
    };
  }, []);

  const shelves = useMemo<Shelf[]>(() => {
    if (!library) return [];
    const byPath = new Map<string, Entry>();
    const list: Shelf[] = [];
    for (const sg of library) {
      const def = systemById(sg.id);
      if (!def || sg.games.length === 0) continue;
      const games = sg.games.map((g) => ({ ...g, system: sg.id }));
      games.forEach((g) => byPath.set(g.path, g));
      list.push({ id: def.id, name: def.name, subtitle: `${def.maker} · ${def.year}`, def, games });
    }
    const recent = Object.entries(plays)
      .sort((a, b) => b[1].lastAt - a[1].lastAt)
      .map(([path]) => byPath.get(path))
      .filter((g): g is Entry => !!g)
      .slice(0, 30);
    if (recent.length) list.unshift({ id: RECENT, name: "Jogados recentemente", subtitle: "Continue de onde parou", games: recent });
    return list;
  }, [library, plays]);

  const shelfIndex = Math.max(0, shelves.findIndex((s) => s.id === nav.system));
  const shelf = shelves[shelfIndex];
  const gameIndex = shelf ? Math.min(nav.game, shelf.games.length - 1) : 0;
  const game = shelf?.games[gameIndex];

  const haptic = () => {
    if (api.isAndroid && localStorage.getItem("haptics") !== '"off"') api.hapticTick().catch(() => {});
  };
  const moveShelf = (delta: number, screen = nav.screen) => {
    if (!shelves.length) return;
    const i = (shelfIndex + delta + shelves.length) % shelves.length;
    haptic();
    setNav({ screen, system: shelves[i].id, game: 0 });
  };
  const moveGame = (delta: number) => {
    if (!shelf) return;
    const i = gameIndex + delta;
    if (i < 0 || i >= shelf.games.length) return;
    haptic();
    setNav({ ...nav, game: i });
  };

  const play = async (g: Entry) => {
    const def = systemById(g.system);
    if (!def) return;
    const l = def.launcher;
    if (!api.isAndroid) return flash("Abrir jogos por aqui só funciona no Android por enquanto.");
    try {
      if (l.kind === "retroarch") {
        store.setRunning(g.path, g.system);
        await api.launchRetroArch("com.retroarch.aarch64", g.path, l.core);
      } else if (l.kind === "duckstation") {
        store.setRunning(g.path, g.system);
        await api.launchIntent({
          packageName: "com.github.stenzek.duckstation",
          activity: ".EmulationActivity",
          extras: { bootPath: g.path },
          romPath: g.path,
        });
      } else {
        flash(`${def.name} abre pelo ${l.emulator} a partir da 0.4. Por enquanto, use o ES-DE.`);
      }
    } catch (e) {
      store.takeRunning();
      flash(`Não abriu: ${e}`);
    }
  };

  useInput((a: Action) => {
    if (debug) return;
    if (a === "select") return setDebug(true);
    if (!shelf) return;
    if (nav.screen === "systems") {
      if (a === "left" || a === "l1") moveShelf(-1);
      else if (a === "right" || a === "r1") moveShelf(1);
      else if (a === "a") setNav({ ...nav, system: shelf.id, screen: "games" });
    } else {
      if (a === "left") moveGame(gameIndex % COLS === 0 ? 0 : -1);
      else if (a === "right") moveGame((gameIndex + 1) % COLS === 0 ? 0 : 1);
      else if (a === "up") moveGame(-COLS);
      else if (a === "down") moveGame(gameIndex + COLS < shelf.games.length ? COLS : shelf.games.length - 1 - gameIndex);
      else if (a === "l1" || a === "l2") moveShelf(-1, "games");
      else if (a === "r1" || a === "r2") moveShelf(1, "games");
      else if (a === "b") setNav({ ...nav, screen: "systems" });
      else if (a === "a" && game) play(game);
    }
  });

  if (debug) return <Debug onClose={() => setDebug(false)} />;

  if (access === false) {
    return (
      <Message title="Liberar acesso aos arquivos">
        O Iserlohn precisa ler as ROMs no cartão SD e as capas do ES-DE. Toque no botão, ative o Iserlohn na lista e
        volte para cá.
        <button className="primary" autoFocus onClick={() => api.storageAccess(true)}>
          Abrir configuração
        </button>
      </Message>
    );
  }
  if (error) {
    return (
      <Message title="Algo deu errado">
        <p className="mono">{error}</p>
        <FolderForm folders={folders} onSave={(f) => (store.saveFolders(f), setFolders(f))} />
        <button onClick={() => setDebug(true)}>Ferramentas de teste</button>
      </Message>
    );
  }
  if (!library) return <Message title="Lendo a biblioteca...">{folders.romsDir}</Message>;
  if (!shelf) {
    return (
      <Message title="Nenhum jogo encontrado">
        Não achei jogos dos sistemas conhecidos em <span className="mono">{folders.romsDir}</span>.
        <FolderForm folders={folders} onSave={(f) => (store.saveFolders(f), setFolders(f))} />
      </Message>
    );
  }

  const toSystems = () => setNav({ ...nav, screen: "systems" });
  return (
    <Stage>
      {nav.screen === "systems" ? (
        <Systems
          shelves={shelves}
          index={shelfIndex}
          plays={plays}
          onPick={(i) => (i === shelfIndex ? setNav({ screen: "games", system: shelves[i].id, game: 0 }) : setNav({ ...nav, system: shelves[i].id, game: 0 }))}
          onMove={moveShelf}
        />
      ) : (
        <Games
          shelf={shelf}
          shelfPos={shelfIndex}
          shelfCount={shelves.length}
          index={gameIndex}
          plays={plays}
          onPick={(i) => (i === gameIndex && game ? play(game) : setNav({ ...nav, game: i }))}
          onPlay={() => game && play(game)}
          onBack={toSystems}
          onMove={(d) => moveShelf(d, "games")}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </Stage>
  );
}

/**
 * As telas são desenhadas em 1280x720, como no protótipo, e escaladas para a tela do aparelho.
 * No Odin 3 (1920x1080 com densidade 2) a WebView tem 960x540, e tudo fica proporcional.
 */
function Stage({ children }: { children: React.ReactNode }) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1280, window.innerHeight / 720));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div className="stage-wrap">
      <div className="stage" style={{ transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="message">
      <span className="eyebrow">Iserlohn</span>
      <h1>{title}</h1>
      <div>{children}</div>
    </main>
  );
}

function FolderForm({ folders, onSave }: { folders: store.Folders; onSave: (f: store.Folders) => void }) {
  const [f, setF] = useState(folders);
  return (
    <div>
      <label>
        Pasta das ROMs <input value={f.romsDir} onChange={(e) => setF({ ...f, romsDir: e.target.value })} />
      </label>
      <label>
        Mídias do ES-DE <input value={f.mediaDir} onChange={(e) => setF({ ...f, mediaDir: e.target.value })} />
      </label>
      <button className="primary" onClick={() => onSave(f)}>
        Ler de novo
      </button>
    </div>
  );
}

/** O símbolo do Iserlohn: esfera com o equador e um ponto âmbar no centro. */
function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#c8e0f4" strokeWidth="1.8">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M6.5 12a5.5 5.5 0 0 1 11 0" />
      <circle cx="12" cy="12" r="1.7" fill="#e8a840" stroke="none" />
    </svg>
  );
}

const Corners = () => <span className="isl-corners" aria-hidden="true" />;

function Hint({ b, round, primary, children }: { b: string; round?: boolean; primary?: boolean; children: React.ReactNode }) {
  return (
    <span className="hint">
      <span className={`key${round ? " round" : ""}${primary ? " primary" : ""}`}>{b}</span>
      {children}
    </span>
  );
}

const Chevron = ({ dir }: { dir: "left" | "right" }) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
  </svg>
);

/** Fundo do sistema: o fanart do último jogado, ou o primeiro jogo que tiver fanart. */
function backdropOf(games: Entry[], plays: Record<string, store.PlayRecord>) {
  const played = games.filter((g) => plays[g.path]).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt);
  const pick = [...played, ...games].find((g) => g.media.fanart || g.media.screenshot);
  return pick?.media.fanart ?? pick?.media.screenshot;
}

function ConsoleArt({ shelf, size }: { shelf: Shelf; size: "big" | "small" }) {
  if (shelf.def?.art) return <img className={`console-art ${size}`} src={`/consoles/${shelf.def.id}.webp`} alt="" />;
  if (shelf.id === RECENT) {
    return (
      <svg className={`console-art ${size}`} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#c8e0f4" strokeWidth="1.4" strokeLinecap="round">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </svg>
    );
  }
  return <span className={`console-mark ${size}`}>{shelf.def?.short ?? shelf.name}</span>;
}

function Systems({
  shelves,
  index,
  plays,
  onPick,
  onMove,
}: {
  shelves: Shelf[];
  index: number;
  plays: Record<string, store.PlayRecord>;
  onPick: (i: number) => void;
  onMove: (d: number) => void;
}) {
  const s = shelves[index];
  const n = shelves.length;
  // Até 2 de cada lado, sem repetir sistema quando há poucos.
  const offsets = n >= 5 ? [-2, -1, 0, 1, 2] : n === 4 ? [-1, 0, 1, 2] : n === 3 ? [-1, 0, 1] : n === 2 ? [0, 1] : [0];
  const total = s.games.reduce((ms, g) => ms + (plays[g.path]?.totalMs ?? 0), 0);
  const last = s.games.filter((g) => plays[g.path]).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt)[0];
  const bg = backdropOf(s.games, plays);

  return (
    <div className="screen">
      {bg && <img className="bg" src={api.fileUrl(bg)} alt="" aria-hidden="true" />}
      <div className="shade shade-systems" aria-hidden="true" />

      <header className="topbar">
        <span className="brand">
          <Logo />
          Iserlohn
        </span>
        <nav className="tabs" aria-label="Seções">
          <span className="tab on">Biblioteca</span>
        </nav>
      </header>

      <div className="flex1" />

      <div className="carousel-nav">
        <span className="pos">
          {index + 1} de {n}
        </span>
        <button type="button" className="sq" onClick={() => onMove(-1)} aria-label="Sistema anterior">
          <Chevron dir="left" />
        </button>
        <button type="button" className="sq" onClick={() => onMove(1)} aria-label="Próximo sistema">
          <Chevron dir="right" />
        </button>
      </div>

      <section className="carousel" aria-label="Sistemas">
        {offsets.map((off) => {
          const i = (index + off + n) % n;
          const c = shelves[i];
          if (off !== 0) {
            return (
              <button key={c.id + off} type="button" className="side-card" style={{ opacity: Math.abs(off) === 2 ? 0.5 : 0.85 }} onClick={() => onPick(i)} aria-label={c.name}>
                <span className="side-art">
                  <ConsoleArt shelf={c} size="small" />
                </span>
                <span className="side-name">{c.id === RECENT ? "Recentes" : c.def?.short ?? c.name}</span>
              </button>
            );
          }
          return (
            <span key={c.id} className="center-wrap">
              <button type="button" className="center-card" onClick={() => onPick(i)} aria-label={`Abrir ${c.name}`}>
                <Corners />
                <span className="center-art">
                  <ConsoleArt shelf={c} size="big" />
                </span>
                <span className="center-body">
                  <span className="maker">{c.subtitle}</span>
                  <span className="center-name">{c.name}</span>
                  <span className="desc">{c.def?.desc ?? "Os últimos jogos que você abriu, de todos os sistemas."}</span>
                  <span className="counts">
                    <span>
                      <b>{c.games.length}</b> jogos
                    </span>
                    <span>
                      <b>{total ? store.formatPlaytime(total) : "0 h"}</b> jogadas
                    </span>
                  </span>
                  <span className="facts">
                    <span className="k">Último jogado</span>
                    <span className="v">
                      {last ? (
                        <>
                          {titleOf(last)} <span className="dim">· {store.formatWhen(plays[last.path].lastAt)}</span>
                        </>
                      ) : (
                        <span className="dim">Nenhum ainda</span>
                      )}
                    </span>
                    {c.def && (
                      <>
                        <span className="k">Emulador</span>
                        <span className={`v${c.def.launcher.kind === "soon" ? " warn" : ""}`}>{launcherLabel(c.def.launcher)}</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            </span>
          );
        })}
      </section>

      <footer className="hints">
        <Hint b="◀ ▶">Navegar</Hint>
        <Hint b="A" round primary>
          Abrir
        </Hint>
        <Hint b="SELECT">Ferramentas</Hint>
      </footer>
    </div>
  );
}

function Games({
  shelf,
  shelfPos,
  shelfCount,
  index,
  plays,
  onPick,
  onPlay,
  onBack,
  onMove,
}: {
  shelf: Shelf;
  shelfPos: number;
  shelfCount: number;
  index: number;
  plays: Record<string, store.PlayRecord>;
  onPick: (i: number) => void;
  onPlay: () => void;
  onBack: () => void;
  onMove: (d: number) => void;
}) {
  const g = shelf.games[index];
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gridRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, shelf.id]);

  const def = systemById(g.system);
  const play = plays[g.path];
  const tags = tagsOf(g.stem);
  const shot = g.media.screenshot ?? g.media.titlescreen;
  const bg = g.media.fanart ?? shot;
  const file = g.path.split("/").pop() ?? "";
  const ext = file.includes(".") ? file.split(".").pop()!.toUpperCase() : "";
  const soon = def?.launcher.kind === "soon";
  const meta = g.meta ?? undefined;

  return (
    <div className="screen">
      {bg && <img className="bg" src={api.fileUrl(bg)} alt="" aria-hidden="true" />}
      <div className="shade shade-games" aria-hidden="true" />

      <header className="topbar games-top">
        <button type="button" className="sq solid" onClick={onBack} aria-label="Voltar para os sistemas">
          <Chevron dir="left" />
        </button>
        <button type="button" className="shoulder" onClick={() => onMove(-1)} aria-label="Sistema anterior">
          L1
        </button>
        <div className="sys-title">
          <h1>{shelf.name}</h1>
          <span className="dim">{shelf.games.length} jogos</span>
        </div>
        <button type="button" className="shoulder" onClick={() => onMove(1)} aria-label="Próximo sistema">
          R1
        </button>
        <span className="dim right">
          Sistema {shelfPos + 1} de {shelfCount} · jogo {index + 1} de {shelf.games.length}
        </span>
      </header>

      <div className="games-body">
        <aside className="panel" aria-label="Jogo selecionado">
          <Snap game={g} shot={shot} />

          <div className="title-block">
            {g.media.marquee ? <img className="marquee" src={api.fileUrl(g.media.marquee)} alt={titleOf(g)} /> : <h2>{titleOf(g)}</h2>}
            <span className="amber-line">{[def?.short, meta?.year, meta?.genre, ...(meta ? [] : tags)].filter(Boolean).join(" · ")}</span>
          </div>

          {meta?.desc && <p className="synopsis">{meta.desc}</p>}

          <div className="facts-grid">
            <span>
              <span className="k">Desenvolvedora</span>
              <span className="v">{meta?.developer ?? meta?.publisher ?? "—"}</span>
            </span>
            <span>
              <span className="k">Jogadores</span>
              <span className="v">{meta?.players ?? "—"}</span>
            </span>
            <span>
              <span className="k">Emulador</span>
              <span className={`v${soon ? " warn" : ""}`}>{def ? launcherLabel(def.launcher) : "?"}</span>
            </span>
            <span>
              <span className="k">Tempo jogado</span>
              <span className="v">{play ? store.formatPlaytime(play.totalMs) : "Nunca jogado"}</span>
            </span>
            <span>
              <span className="k">Última vez</span>
              <span className="v">{play ? store.formatWhen(play.lastAt) : "Nenhuma"}</span>
            </span>
            <span>
              <span className="k">Arquivo</span>
              <span className="v">{ext || "?"} · {tags.length ? tags.join(", ") : "cartão SD"}</span>
            </span>
          </div>

          <div className="actions">
            <button type="button" className={`btn-play${soon ? " off" : ""}`} onClick={onPlay}>
              {!soon && <Corners />}
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M7 4.5v15l12-7.5z" />
              </svg>
              {soon ? "Em breve" : "Jogar"}
            </button>
          </div>
        </aside>

        <section className="grid-wrap" aria-label="Jogos">
          <div className="grid" ref={gridRef}>
            {shelf.games.map((x, i) => {
              const on = i === index;
              const ratio = systemById(x.system)?.coverRatio ?? 1;
              return (
                <button key={x.path} type="button" className={`tile${on ? " on" : ""}`} style={{ aspectRatio: String(ratio) }} onClick={() => onPick(i)} aria-label={titleOf(x)} aria-pressed={on}>
                  {on && <Corners />}
                  {x.media.cover ? <img src={api.fileUrl(x.media.cover)} alt="" loading="lazy" /> : <span className="tile-name">{titleOf(x)}</span>}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <footer className="hints">
        <Hint b="L1 R1">Trocar sistema</Hint>
        <Hint b="A" round primary>
          Jogar
        </Hint>
        <Hint b="B" round>
          Sistemas
        </Hint>
        <Hint b="SELECT">Ferramentas</Hint>
      </footer>
    </div>
  );
}

/**
 * Print do jogo. Parado 1 segundo no mesmo jogo, troca pelo vídeo de prévia do ES-DE (sem som).
 */
function Snap({ game, shot }: { game: api.Game; shot?: string }) {
  const [playing, setPlaying] = useState(false);
  const video = game.media.video;
  useEffect(() => {
    setPlaying(false);
    if (!video) return;
    const t = window.setTimeout(() => setPlaying(true), 1000);
    return () => window.clearTimeout(t);
  }, [game.path, video]);

  return (
    <div className="snap">
      {playing && video ? (
        <video key={video} src={api.fileUrl(video)} autoPlay muted loop playsInline onError={() => setPlaying(false)} />
      ) : shot ? (
        <img src={api.fileUrl(shot)} alt={`Tela de ${titleOf(game)}`} />
      ) : (
        <span className="dim">Sem imagem</span>
      )}
      <span className="snap-tags">
        {video && !playing && (
          <span>
            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 4v16l14-8z" />
            </svg>
            Vídeo começa em 1 s
          </span>
        )}
        <span className="push">{playing ? "Vídeo" : "Print do jogo"}</span>
      </span>
    </div>
  );
}
