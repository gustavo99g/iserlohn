// Grade de jogos e painel do jogo selecionado (artboard 2b).
import { memo, useCallback, useEffect, useRef, useState } from "react";
import * as api from "./api";
import { Backdrop } from "./Backdrop";
import { COLS, Entry, Filter, PANEL_W, Shelf, TILE_W, titleOf } from "./entries";
import { Sound } from "./sound";
import * as store from "./store";
import { launcherFor, launcherLabel, systemById, tagsOf } from "./systems";
import { EmptySystem } from "./States";
import { Thumb } from "./Thumb";
import { useWindow } from "./useWindow";
import { Chevron, Corners, Hint, Star } from "./ui";

/** Proporção das capas de cada sistema, medida nas próprias capas (caminho -> largura/altura). */
const coverRatios = new Map<string, Map<string, number>>();
/** Capas medidas por sistema: com esta amostra a proporção já não muda. */
const RATIO_SAMPLE = 40;

function medianRatio(system: string) {
  const all = [...(coverRatios.get(system)?.values() ?? [])].sort((a, b) => a - b);
  return all.length >= 3 ? all[Math.floor(all.length / 2)] : undefined;
}

/** Uma capa da grade. Só é refeita quando algo dela muda: andar no direcional mexe em duas, não em todas. */
const Tile = memo(function Tile({ game: x, i, on, fav, hidden, ratio, onPick, onSize }: { game: Entry; i: number; on: boolean; fav: boolean; hidden: boolean; ratio: number; onPick: (i: number) => void; onSize: (path: string, t: api.Thumb) => void }) {
  return (
    <button type="button" className={`tile${on ? " on" : ""}${hidden ? " hidden-game" : ""}`} style={{ aspectRatio: String(ratio) }} onClick={() => onPick(i)} aria-label={titleOf(x)} aria-pressed={on}>
      {on && <Corners />}
      {x.media.cover ? <Thumb path={x.media.cover} width={TILE_W} alt="" onSize={(t) => onSize(x.path, t)} /> : <span className="tile-name">{titleOf(x)}</span>}
      {fav && (
        <span className="tile-fav">
          <Star size={12} />
        </span>
      )}
    </button>
  );
});

export function Games({
  shelf,
  shelfPos,
  shelfCount,
  index,
  plays,
  favs,
  hidden,
  filter,
  prefs,
  paused,
  onPick,
  onPlay,
  onDetails,
  onFav,
  onBack,
  onMove,
  empty,
  offline,
}: {
  shelf: Shelf;
  shelfPos: number;
  shelfCount: number;
  index: number;
  plays: Record<string, store.PlayRecord>;
  favs: Set<string>;
  hidden: Set<string>;
  filter?: Filter;
  prefs: store.Prefs;
  paused: boolean;
  onPick: (i: number) => void;
  onPlay: () => void;
  onDetails: () => void;
  onFav: () => void;
  onBack: () => void;
  onMove: (d: number) => void;
  /** Sistema sem jogos (17b): pasta onde os jogos deveriam estar e as ações da tela vazia. */
  empty: { dir: string; onRescan: () => void; onFolders: () => void; sound: (s: Sound) => void };
  /** Servidor configurado e fora do ar (17c): a faixa de aviso, com os saves na fila. */
  offline?: { pending: number; wrongToken: boolean };
}) {
  const g = shelf.games[index];
  // Proporção das capas: a medida nas capas deste sistema; até lá, a do cadastro do sistema.
  const ratioKey = shelf.id;
  const fallbackRatio = shelf.def?.coverRatio ?? 0.75;
  const [ratio, setRatio] = useState(() => medianRatio(ratioKey) ?? fallbackRatio);
  useEffect(() => setRatio(medianRatio(ratioKey) ?? fallbackRatio), [ratioKey, fallbackRatio]);
  const onSize = useCallback(
    (path: string, t: api.Thumb) => {
      if (!t.width || !t.height) return;
      let m = coverRatios.get(ratioKey);
      if (!m) coverRatios.set(ratioKey, (m = new Map()));
      if (m.size >= RATIO_SAMPLE) return;
      m.set(path, t.width / t.height);
      const med = medianRatio(ratioKey);
      if (med) setRatio((prev) => (Math.abs(prev - med) > 0.03 ? med : prev));
    },
    [ratioKey],
  );
  const win = useWindow({ count: shelf.games.length, cols: COLS, gap: 20, index, list: shelf.id, size: ratio });
  const pick = useRef(onPick);
  pick.current = onPick;
  const pickTile = useCallback((i: number) => pick.current(i), []);

  const header = (
    <header className="topbar games-top">
      <button type="button" className="sq solid" onClick={onBack} aria-label="Voltar para os sistemas">
        <Chevron dir="left" />
      </button>
      <button type="button" className="shoulder" onClick={() => onMove(-1)} aria-label="Sistema anterior">
        L1
      </button>
      <div className="sys-title">
        <h1>{shelf.name}</h1>
        <span className="dim">{shelf.games.length === shelf.all.length ? `${shelf.games.length} jogos` : `${shelf.games.length} de ${shelf.all.length}`}</span>
      </div>
      <button type="button" className="shoulder" onClick={() => onMove(1)} aria-label="Próximo sistema">
        R1
      </button>
      <span className="dim right">
        {[filter?.genre, filter?.decade && `anos ${filter.decade.slice(2)}`].filter(Boolean).join(" · ") || store.SORT_LABEL[prefs.sort]}
        {shelf.games.length > 0 && ` · jogo ${index + 1} de ${shelf.games.length}`}
        {shelfCount > 1 && ` · sistema ${shelfPos + 1} de ${shelfCount}`}
      </span>
    </header>
  );
  if (!g) {
    return (
      <div className="screen">
        <div className="shade shade-games" aria-hidden="true" />
        {header}
        <EmptySystem name={shelf.def?.name ?? shelf.name} dir={empty.dir} onRescan={empty.onRescan} onFolders={empty.onFolders} sound={empty.sound} />
        <footer className="hints">
          <Hint b="L1 R1">Sistema</Hint>
          <Hint b="A" round primary>
            Confirmar
          </Hint>
          <Hint b="B" round>
            Sistemas
          </Hint>
        </footer>
      </div>
    );
  }

  const def = systemById(g.system);
  const play = plays[g.path];
  const tags = tagsOf(g.stem);
  const bg = g.media.fanart ?? g.media.screenshot ?? g.media.titlescreen;
  const file = g.path.split("/").pop() ?? "";
  const ext = file.includes(".") ? file.split(".").pop()!.toUpperCase() : "";
  const soon = def?.launcher.kind === "soon";
  const meta = g.meta ?? undefined;
  const fav = favs.has(g.path);

  return (
    <div className="screen">
      <Backdrop path={bg} />
      <div className="shade shade-games" aria-hidden="true" />

      {header}

      {offline && (
        <div className="offline-bar" role="status">
          <span className="dot" />
          <span className="strong">{offline.wrongToken ? "O servidor recusou o token" : "Sem conexão com o servidor"}</span>
          <span className="dim">
            Dá para jogar o que está no aparelho.
            {offline.pending > 0 ? ` ${offline.pending === 1 ? "O save novo será enviado" : `Os ${offline.pending} saves novos serão enviados`} ${offline.wrongToken ? "com o token certo" : "quando a conexão voltar"}.` : ` Os saves novos sobem ${offline.wrongToken ? "com o token certo" : "quando a conexão voltar"}.`}
          </span>
          <span className="dim retry">{offline.wrongToken ? "Troque em Configurações, Servidor" : "Tentando de novo a cada 20 s"}</span>
        </div>
      )}

      <div className="games-body">
        <aside className="panel" aria-label="Jogo selecionado">
          <Snap game={g} withSound={prefs.videoSound} paused={paused} />

          <div className="title-block">
            <h2>{titleOf(g)}</h2>
            <span className="amber-line">
              {fav && (
                <span className="fav-mark">
                  <Star size={13} /> Favorito ·{" "}
                </span>
              )}
              {[def?.short, meta?.year, meta?.genre, ...(meta ? [] : tags)].filter(Boolean).join(" · ")}
            </span>
            {meta?.rating !== undefined && meta.rating > 0 && <Rating value={meta.rating} />}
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
              <span className={`v${soon ? " warn" : ""}`}>{def ? launcherLabel(launcherFor(def, prefs, g.path)) : "?"}</span>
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
              <span className="v">
                {ext || "?"} · {g.discs && g.discs.length > 1 ? `${g.discs.length} discos` : tags.length ? tags.join(", ") : "cartão SD"}
              </span>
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
            <button type="button" className="btn-detail" onClick={onDetails}>
              Detalhes
            </button>
            <button type="button" className={`btn-side${fav ? " on" : ""}`} onClick={onFav} aria-pressed={fav}>
              <span className="key round">X</span>
              <Star size={14} />
            </button>
          </div>
        </aside>

        <section className="grid-wrap" aria-label="Jogos" ref={win.scroller} onScroll={win.onScroll}>
          <div className="grid" ref={win.grid} style={win.style}>
            {shelf.games.slice(win.from, win.to).map((x, k) => (
              <Tile key={x.path} game={x} i={win.from + k} on={win.from + k === index} fav={favs.has(x.path)} hidden={hidden.has(x.path)} ratio={ratio} onPick={pickTile} onSize={onSize} />
            ))}
          </div>
        </section>
      </div>

      <footer className="hints">
        <Hint b="L1 R1">Sistema</Hint>
        <Hint b="L2 R2">Letra</Hint>
        <Hint b="SELECT">Opções</Hint>
        <Hint b="A" round primary>
          Jogar
        </Hint>
        <Hint b="Y" round>
          Detalhes
        </Hint>
        <Hint b="X" round>
          Favoritar
        </Hint>
        <Hint b="B" round>
          Voltar
        </Hint>
      </footer>
    </div>
  );
}

/** Espera antes de trocar a capa pelo vídeo de prévia. */
const VIDEO_DELAY = 2000;

/**
 * Painel do jogo: mostra a capa; parado 2 segundos no mesmo jogo, toca o vídeo de prévia do ES-DE com som.
 * Sem capa, mostra o print. Para quando o app sai da frente (ao abrir o emulador) ou um extra está aberto.
 */
function Snap({ game, withSound, paused }: { game: api.Game; withSound: boolean; paused: boolean }) {
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const video = game.media.video;
  const still = game.media.cover ?? game.media.screenshot ?? game.media.titlescreen;

  useEffect(() => {
    setPlaying(false);
    if (!video || paused) return;
    const t = window.setTimeout(() => setPlaying(true), VIDEO_DELAY);
    return () => window.clearTimeout(t);
  }, [game.path, video, paused]);

  useEffect(() => {
    const v = videoRef.current;
    if (!playing || !v) return;
    v.muted = !withSound;
    v.volume = 0.8;
    // Se o Android não deixar tocar com som, toca sem.
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => setPlaying(false));
    });
  }, [playing, withSound, video]);

  return (
    <div className="snap">
      {playing && video ? (
        <video key={video} ref={videoRef} src={api.fileUrl(video)} loop playsInline onError={() => setPlaying(false)} />
      ) : still ? (
        <Thumb key={still} path={still} width={PANEL_W} alt={`Capa de ${titleOf(game)}`} eager />
      ) : (
        <span className="dim">Sem imagem</span>
      )}
      <span className="snap-tags">
        {video && !playing && (
          <span>
            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 4v16l14-8z" />
            </svg>
            Vídeo em 2 s
          </span>
        )}
        <span className="push">{playing ? "Vídeo" : game.media.cover ? "Capa" : "Print do jogo"}</span>
      </span>
    </div>
  );
}

/** Nota do ES-DE (0 a 1) em cinco estrelas, com meia estrela. */
function Rating({ value }: { value: number }) {
  const halves = Math.round(value * 10);
  return (
    <span className="rating" aria-label={`Nota ${(value * 5).toFixed(1)} de 5`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(2, halves - i * 2));
        return (
          <span key={i} className={`star s${fill}`}>
            <Star size={14} />
          </span>
        );
      })}
      <span className="dim">{(value * 5).toFixed(1)}</span>
    </span>
  );
}
