// Carrossel de sistemas (artboard 2a).
import { Backdrop } from "./Backdrop";
import { Entry, FAVS, Shelf, titleOf } from "./entries";
import * as store from "./store";
import { EmuPrefs, launcherFor, launcherLabel } from "./systems";
import { Chevron, Corners, Hint, Logo, Star } from "./ui";

/** Fundo do sistema: o fanart do último jogado, ou o primeiro jogo que tiver fanart. */
function backdropOf(games: Entry[], plays: Record<string, store.PlayRecord>) {
  const played = games.filter((g) => plays[g.path]).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt);
  const pick = [...played, ...games].find((g) => g.media.fanart) ?? [...played, ...games].find((g) => g.media.screenshot);
  return pick?.media.fanart ?? pick?.media.screenshot;
}

function ConsoleArt({ shelf, size }: { shelf: Shelf; size: "big" | "small" }) {
  if (shelf.def?.art) return <img className={`console-art ${size}`} src={`/consoles/${shelf.def.id}.webp`} alt="" />;
  if (shelf.id === FAVS) {
    return (
      <span className={`console-art ${size} fav-art`}>
        <Star size={size === "big" ? 80 : 40} />
      </span>
    );
  }
  return <span className={`console-mark ${size}`}>{shelf.def?.short ?? shelf.name}</span>;
}

export function Systems({
  onExplore,
  shelves,
  index,
  plays,
  emu,
  onPick,
  onMove,
  menuOpen,
  onMenu,
}: {
  shelves: Shelf[];
  index: number;
  plays: Record<string, store.PlayRecord>;
  emu: EmuPrefs;
  onPick: (i: number) => void;
  onMove: (d: number) => void;
  menuOpen: boolean;
  onMenu: () => void;
  onExplore: () => void;
}) {
  const s = shelves[index];
  const n = shelves.length;
  // Até 2 de cada lado, sem repetir sistema quando há poucos.
  const offsets = n >= 5 ? [-2, -1, 0, 1, 2] : n === 4 ? [-1, 0, 1, 2] : n === 3 ? [-1, 0, 1] : n === 2 ? [0, 1] : [0];
  const total = s.games.reduce((ms, g) => ms + (plays[g.path]?.totalMs ?? 0), 0);
  const last = s.games.filter((g) => plays[g.path]).sort((a, b) => plays[b.path].lastAt - plays[a.path].lastAt)[0];

  return (
    <div className="screen">
      <Backdrop path={backdropOf(s.games, plays)} />
      <div className="shade shade-systems" aria-hidden="true" />

      <header className="topbar">
        <span className="brand">
          <Logo />
          Iserlohn
        </span>
        <nav className="tabs" aria-label="Seções">
          <span className="tab-key">L1</span>
          <button type="button" className="tab" onClick={onExplore}>
            Explorar
          </button>
          <span className="tab on">Biblioteca</span>
          <span className="tab-key">R1</span>
        </nav>
        <div className="top-right">
          <button type="button" className={`menu-btn${menuOpen ? " open" : ""}`} onClick={onMenu} aria-label="Menu" aria-expanded={menuOpen}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span className="menu-btn-key">START</span>
          </button>
        </div>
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
                <span className="side-name">{c.def?.short ?? c.name}</span>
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
                        <span className={`v${c.def.launcher.kind === "soon" ? " warn" : ""}`}>{launcherLabel(launcherFor(c.def, emu))}</span>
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
        <Hint b="START">Menu</Hint>
      </footer>
    </div>
  );
}
