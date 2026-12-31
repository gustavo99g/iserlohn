import { useEffect, useMemo, useState } from "react";
import * as api from "./api";
import { Backdrop } from "./Backdrop";
import { titleOf } from "./entries";
import { systemById } from "./systems";

/** Tempo de cada fanart na proteção de tela; vídeo troca quando acaba (ou depois de 30 s). */
const SAVER_STILL = 10000;
const SAVER_VIDEO_MAX = 30000;

/** Proteção de tela: vídeos e fanarts de jogos ao acaso, com o nome. Qualquer botão ou toque sai. */
export function Screensaver({ library }: { library: api.SystemGames[] | null }) {
  const pool = useMemo(
    () => (library ?? []).flatMap((sg) => sg.games.filter((g) => g.media.video || g.media.fanart).map((g) => ({ ...g, system: sg.id }))),
    [library],
  );
  const pickOne = () => pool[Math.floor(Math.random() * pool.length)];
  const [g, setG] = useState(pickOne);
  const next = () => setG(pickOne());

  useEffect(() => {
    if (!g) return;
    const t = window.setTimeout(next, g.media.video ? SAVER_VIDEO_MAX : SAVER_STILL);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g]);

  if (!g) return <div className="saver" />;
  const def = systemById(g.system);
  return (
    <div className="saver">
      {g.media.video ? (
        <video key={g.path} src={api.fileUrl(g.media.video)} autoPlay muted playsInline onEnded={next} onError={next} />
      ) : (
        <Backdrop path={g.media.fanart} />
      )}
      <div className="saver-label">
        {g.media.marquee ? <img src={api.fileUrl(g.media.marquee)} alt="" /> : <span className="saver-title">{titleOf(g)}</span>}
        <span className="dim">{[def?.name, g.meta?.year].filter(Boolean).join(" · ")}</span>
      </div>
    </div>
  );
}
