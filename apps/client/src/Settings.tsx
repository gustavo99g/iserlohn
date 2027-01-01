// Configurações no visual do protótipo (artboard Configurações): seções à esquerda, cartões à direita.
// Controle: na coluna, ▲▼ escolhe a seção e ▶ ou A entra; nos cartões, ▲▼ escolhe, A altera,
// ◀▶ troca o valor das opções de lista, B volta para a coluna (e da coluna, fecha).
import { useEffect, useRef, useState } from "react";
import { SYSTEMS, launcherFor, launcherLabel } from "./systems";
import * as api from "./api";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

type Row =
  | { kind: "toggle"; label: string; desc?: string; on: boolean; set: (v: boolean) => void }
  | { kind: "choice"; label: string; desc?: string; value: string; change: (d: number) => void }
  | { kind: "action"; label: string; desc?: string; button: string; act: () => void }
  | { kind: "info"; label: string; desc?: string };
type Section = { id: string; label: string; rows: Row[] };

const SORTS: store.Sort[] = ["az", "played", "recent"];
const SAVER_MINUTES = [0, 1, 3, 5, 10];
const cycle = <T,>(list: T[], cur: T, d: number) => list[(list.indexOf(cur) + d + list.length) % list.length];
const selectable = (r: Row) => r.kind !== "info";

export function Settings({
  prefs,
  folders,
  scanning,
  lastScan,
  onPrefs,
  onFolders,
  onRescan,
  onDebug,
  onSetup,
  scrape,
  keys,
  onKeys,
  onScrape,
  onStopScrape,
  onClearScraped,
  review,
  onReview,
  onEmulators,
  server,
  onServer,
  pending,
  catalog,
  onClose,
  sound,
}: {
  prefs: store.Prefs;
  folders: store.Folders;
  scanning: boolean;
  lastScan?: number;
  onPrefs: (p: store.Prefs) => void;
  onFolders: (f: store.Folders) => void;
  onRescan: () => void;
  onDebug: () => void;
  onSetup: () => void;
  /** Andamento do scraper, quando está rodando ou acabou de rodar. */
  scrape: ScrapeStatus | null;
  keys: store.ScraperKeys;
  onKeys: (k: store.ScraperKeys) => void;
  onScrape: (retry: boolean) => void;
  onStopScrape: () => void;
  onClearScraped: () => void;
  /** Quantos jogos estão na lista para revisar. */
  review: number;
  onReview: () => void;
  /** Abre a tela 9 (Emuladores por sistema). */
  onEmulators: () => void;
  /** Servidor de saves (0.5). */
  server: store.Server;
  onServer: (s: store.Server) => void;
  /** Saves que ficaram na fila (sessões sem rede) e o botão de enviar agora. */
  pending: { titles: string[]; sending: boolean; onSend: () => void };
  /** Catálogo da loja: quando foi montado e o botão de montar de novo. */
  catalog: { systems: number; builtAt?: number; refreshing: string[]; onRefresh: () => void };
  onClose: () => void;
  sound: (s: Sound) => void;
}) {
  const [sec, setSec] = useState(0);
  const [zone, setZone] = useState<"nav" | "rows">("nav");
  const [row, setRow] = useState(0);
  const [editing, setEditing] = useState<null | "folders" | "keys" | "server">(null);
  // O que o servidor guarda (GET /saves): null enquanto pergunta, false se não respondeu.
  const [stored, setStored] = useState<api.SaveVersion[] | null | false>(null);
  const [wrongToken, setWrongToken] = useState(false);
  const [backup, setBackup] = useState<Awaited<ReturnType<typeof api.backupStatus>>>(null);
  useEffect(() => {
    const cfg = store.syncCfg(prefs);
    setBackup(null);
    setWrongToken(false);
    if (!cfg) return setStored(false);
    setStored(null);
    api
      .syncOverview(cfg)
      .then((v) => setStored(v ?? false))
      .catch((e) => {
        setStored(false);
        setWrongToken(api.isWrongToken(e));
      });
    api.backupStatus(cfg).then(setBackup).catch(() => {});
    // Só quando o servidor muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.url, server.token]);
  const [clearing, setClearing] = useState(false);
  useEffect(() => setClearing(false), [sec, zone, row]);
  const rowsRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<store.Prefs>) => onPrefs({ ...prefs, ...patch });

  const saves = stored ? stored.filter((v) => v.kind !== "state") : [];
  const states = stored ? stored.filter((v) => v.kind === "state") : [];
  const bytes = stored ? stored.reduce((t, v) => t + v.size, 0) : 0;
  const sections: Section[] = [
    {
      id: "server",
      label: "Servidor e saves",
      rows: [
        {
          kind: "action",
          label: "Servidor",
          desc: !server.url
            ? "Não configurado · os saves ficam só neste aparelho"
            : stored === null
              ? `${server.url} · conferindo…`
              : wrongToken
                ? `${server.url} · recusou o token. Confira com o API_TOKEN do .env da VPS`
              : stored === false
                ? `${server.url} · sem resposta agora`
                : `${server.url} · conectado`,
          button: server.url ? "Editar" : "Configurar",
          act: () => setEditing("server"),
        },
        {
          kind: "info",
          label: "Guardado no servidor",
          desc: stored
            ? `${saves.length} ${saves.length === 1 ? "save" : "saves"} e ${states.length} ${states.length === 1 ? "save state" : "save states"} · ${formatBytes(bytes)} nas versões em uso`
            : "Aparece quando o servidor responder",
        },
        ...(backup ? [{ kind: "info" as const, label: "Backup do servidor", desc: backupText(backup.ok_ms, backup.failed_ms) }] : []),
        {
          kind: "toggle",
          label: "Guardar save states no servidor",
          desc: prefs.syncStates ? "Os 2 mais novos de cada sessão vão junto com o save do jogo" : "Desligado, só os saves do jogo são enviados",
          on: prefs.syncStates,
          set: (v) => set({ syncStates: v }),
        },
        {
          kind: "action",
          label: "Saves esperando o servidor",
          desc: pending.sending
            ? "Enviando…"
            : pending.titles.length
              ? `${pending.titles.length} ${pending.titles.length === 1 ? "jogo" : "jogos"} de sessões sem rede: ${pending.titles.slice(0, 3).join(", ")}${pending.titles.length > 3 ? "…" : ""}. Vão sozinhos quando o servidor voltar`
              : server.url
                ? "Nenhum · tudo o que você jogou já está no servidor"
                : "Nenhum · sem servidor, os saves ficam só neste aparelho",
          button: pending.sending ? "Enviando" : "Enviar agora",
          act: () => !pending.sending && pending.titles.length > 0 && server.url && pending.onSend(),
        },
        { kind: "info", label: "Nome deste aparelho", desc: `${prefs.deviceName || "Sem nome"} · aparece no histórico e na tela de conflito. Muda em Biblioteca, Refazer o primeiro uso` },
        { kind: "info", label: "Como funciona", desc: "Antes de abrir um jogo, o Iserlohn baixa o save mais novo do servidor. Ao fechar, envia o que mudou. O servidor guarda as últimas versões de cada save, para voltar pelo histórico nos Detalhes" },
      ],
    },
    {
      id: "store",
      label: "Loja",
      rows: [
        {
          kind: "action",
          label: "Atualizar o catálogo",
          desc: catalog.refreshing.length
            ? `Montando de novo: ${catalog.refreshing.length} ${catalog.refreshing.length === 1 ? "plataforma" : "plataformas"} na fila…`
            : catalog.systems
              ? `${catalog.systems} ${catalog.systems === 1 ? "plataforma" : "plataformas"}${catalog.builtAt ? ` · montado em ${new Date(catalog.builtAt).toLocaleDateString("pt-BR")}` : ""}. Vale 30 dias; atualize para ver jogos e notas novas do IGDB`
              : "O catálogo é montado quando você abre o Explorar",
          button: catalog.refreshing.length ? "Montando" : "Atualizar",
          act: () => !catalog.refreshing.length && catalog.onRefresh(),
        },
      ],
    },
    {
      id: "library",
      label: "Biblioteca",
      rows: [
        { kind: "info", label: "Pasta das ROMs", desc: store.romsDirsOf(folders).join(" · ") || "não definida" },
        { kind: "info", label: "Mídias do ES-DE", desc: folders.mediaDir },
        { kind: "action", label: "Trocar as pastas", desc: "Abre os campos para digitar (pelo toque)", button: "Editar", act: () => setEditing("folders") },
        {
          kind: "action",
          label: "Ler a biblioteca de novo",
          desc: scanning
            ? "Lendo o cartão..."
            : lastScan
              ? `Última leitura: ${new Date(lastScan).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
              : "Ainda não lida",
          button: scanning ? "Lendo" : "Ler agora",
          act: onRescan,
        },
        { kind: "choice", label: "Ordem dos jogos", desc: "Também muda pelo Select, na lista de jogos", value: store.SORT_LABEL[prefs.sort], change: (d) => set({ sort: cycle(SORTS, prefs.sort, d) }) },
        { kind: "toggle", label: "Mostrar sistemas sem jogos", desc: "Todos os sistemas conhecidos aparecem no carrossel, mesmo vazios", on: prefs.showEmpty, set: (v) => set({ showEmpty: v }) },
        { kind: "action", label: "Refazer o primeiro uso", desc: prefs.deviceName ? `Nome do aparelho: ${prefs.deviceName}` : "Nome do aparelho e pastas de jogos", button: "Abrir", act: onSetup },
        { kind: "toggle", label: "Mostrar jogos escondidos", desc: "Aparecem apagados na grade, para você trazer de volta", on: prefs.showHidden, set: (v) => set({ showHidden: v }) },
      ],
    },
    {
      id: "art",
      label: "Artes",
      rows: [
        {
          kind: "action",
          label: "Baixar as artes que faltam",
          desc: scrape
            ? scrape.running
              ? `${scrape.done} de ${scrape.total} · ${scrape.current}`
              : `Pronto: ${scrape.got} artes e dados novos em ${scrape.total} jogos${scrape.review ? ` · ${scrape.review} para revisar` : ""}${scrape.error ? ` · ${scrape.error}` : ""}`
            : "Capas e prints; com as chaves abaixo, também fanart, logo, descrição, ano e gênero",
          button: scrape?.running ? "Parar" : "Baixar",
          act: () => (scrape?.running ? onStopScrape() : onScrape(false)),
        },
        {
          kind: "action",
          label: "Jogos para revisar",
          desc: review ? `${review} ${review > 1 ? "jogos ficaram" : "jogo ficou"} sem capa ou com dúvida no jogo achado · escolha o certo na lista de resultados` : "Nenhum: os jogos sem capa ou com dúvida aparecem aqui depois de baixar",
          button: "Revisar",
          act: () => review > 0 && !scrape?.running && onReview(),
        },
        { kind: "action", label: "Tentar de novo os que faltaram", desc: "Por padrão, jogo sem arte só é procurado de novo quando você muda as fontes", button: "Tentar", act: () => !scrape?.running && onScrape(true) },
        { kind: "action", label: "Chave do SteamGridDB", desc: keys.steamgriddb && keys.steamgriddb === store.BUILT_IN_SGDB ? "A do app · fanart, logo e capa" : keys.steamgriddb ? "Definida · fanart, logo e capa" : "Não definida · gere em steamgriddb.com, Preferências, API", button: "Editar", act: () => setEditing("keys") },
        {
          kind: "action",
          label: "Chave do RetroAchievements",
          desc: keys.ra && keys.ra === store.BUILT_IN_RA ? "A do app · capa, tela de título e print, pelo arquivo da ROM" : keys.ra ? "Definida · capa, tela de título e print" : "Não definida · gere no seu perfil em retroachievements.org, Configurações, Chave da API web",
          button: "Editar",
          act: () => setEditing("keys"),
        },
        {
          kind: "action",
          label: "IGDB (Twitch)",
          desc: store.hasIgdb(keys) ? (keys.igdb.clientId === store.BUILT_IN_IGDB.clientId ? "A do app · capa, print, fanart, descrição, ano e gênero" : "Definida · capa, print, fanart, descrição, ano e gênero") : "Não definida · crie um app em dev.twitch.tv e use o Client ID e o Client Secret",
          button: "Editar",
          act: () => setEditing("keys"),
        },
        { kind: "info", label: "Sem chave nenhuma", desc: "Usa as capas do libretro, que batem com ROMs no padrão No-Intro e Redump" },
        {
          kind: "action",
          label: "Apagar as artes baixadas",
          desc: clearing ? "Aperte de novo para apagar capas, fanarts, logos e descrições que o app baixou" : "As mídias do ES-DE continuam",
          button: clearing ? "Confirmar" : "Apagar",
          act: () => {
            // Baixar tudo de novo leva horas: um toque só não apaga.
            if (clearing) onClearScraped();
            setClearing(!clearing);
          },
        },
      ],
    },
    {
      id: "emulators",
      label: "Emuladores",
      rows: [
        {
          kind: "action",
          label: "Emuladores por sistema",
          desc: "Qual emulador abre cada sistema, o que falta instalar e a BIOS",
          button: "Abrir",
          act: onEmulators,
        },
        ...SYSTEMS.filter((s) => s.launcher.kind !== "soon").map((s): Row => ({ kind: "info", label: s.name, desc: launcherLabel(launcherFor(s, prefs)) })),
        {
          kind: "info",
          label: "Exceções por jogo",
          desc: Object.keys(prefs.gameEmulators).length ? `${Object.keys(prefs.gameEmulators).length} jogos abrem num emulador próprio (Trocar emulador, nos detalhes)` : "Nenhuma · use Trocar emulador nos detalhes do jogo",
        },
      ],
    },
    {
      id: "screen",
      label: "Tela e som",
      rows: [
        { kind: "toggle", label: "Som da navegação", desc: "Clique curto ao mover e confirmar", on: prefs.sounds, set: (v) => set({ sounds: v }) },
        { kind: "toggle", label: "Vibração ao navegar", on: prefs.haptics, set: (v) => set({ haptics: v }) },
        { kind: "toggle", label: "Vídeo de prévia com som", desc: "O vídeo começa 2 s depois de parar num jogo", on: prefs.videoSound, set: (v) => set({ videoSound: v }) },
        {
          kind: "choice",
          label: "Proteção de tela",
          desc: "Vídeos e fanarts dos seus jogos quando o aparelho fica parado",
          value: prefs.screensaver ? `${prefs.screensaver} min` : "Desligada",
          change: (d) => set({ screensaver: cycle(SAVER_MINUTES, prefs.screensaver, d) }),
        },
      ],
    },
    {
      id: "about",
      label: "Sobre o Iserlohn",
      rows: [
        { kind: "info", label: "Versão 0.5", desc: "Saves no seu servidor, com histórico e conflito, e a loja com o catálogo de cada plataforma." },
        { kind: "info", label: "Fotos dos consoles", desc: "Evan Amos, Wikimedia Commons (domínio público, CC0 e CC BY-SA 3.0)" },
        { kind: "action", label: "Ferramentas de teste", desc: "Testes do controle, do cartão SD e do servidor", button: "Abrir", act: onDebug },
      ],
    },
  ];

  const cur = sections[sec];
  const rows = cur.rows;
  const firstRow = rows.findIndex(selectable);

  useEffect(() => {
    if (zone === "rows") rowsRef.current?.children[row]?.scrollIntoView({ block: "nearest" });
  }, [zone, row]);

  const activate = (r: Row, d = 1) => {
    if (r.kind === "toggle") r.set(!r.on);
    else if (r.kind === "choice") r.change(d);
    else if (r.kind === "action") r.act();
  };
  const step = (dir: 1 | -1) => {
    let i = row + dir;
    while (i >= 0 && i < rows.length && !selectable(rows[i])) i += dir;
    if (i < 0 || i >= rows.length) return;
    sound("move");
    setRow(i);
  };

  useInput((a: Action) => {
    if (editing) return;
    if (zone === "nav") {
      if (a === "up" || a === "down") {
        const i = Math.min(sections.length - 1, Math.max(0, sec + (a === "up" ? -1 : 1)));
        if (i !== sec) sound("move");
        setSec(i);
      } else if ((a === "right" || a === "a") && firstRow >= 0) {
        sound("ok");
        setZone("rows");
        setRow(firstRow);
      } else if (a === "b" || a === "start") {
        sound("back");
        onClose();
      }
      return;
    }
    const r = rows[row];
    if (a === "up") step(-1);
    else if (a === "down") step(1);
    else if (a === "a") {
      sound("ok");
      activate(r);
    } else if ((a === "left" || a === "right") && r.kind === "choice") {
      sound("move");
      r.change(a === "left" ? -1 : 1);
    } else if (a === "left" || a === "b") {
      sound("back");
      setZone("nav");
    } else if (a === "start") {
      sound("back");
      onClose();
    }
  });

  return (
    <div className="screen settings">
      <header className="topbar settings-top">
        <button type="button" className="sq solid" onClick={onClose} aria-label="Voltar">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1>Configurações</h1>
      </header>

      <div className="settings-body">
        <nav className="settings-nav" aria-label="Seções das configurações">
          {sections.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={`settings-sec${i === sec ? " on" : ""}`}
              onClick={() => {
                setSec(i);
                setZone("nav");
              }}
            >
              {i === sec && zone === "nav" && <span className="isl-corners" aria-hidden="true" />}
              {s.label}
            </button>
          ))}
        </nav>

        <section className="settings-rows" ref={rowsRef} aria-label={cur.label}>
          {rows.map((r, i) => {
            const focus = zone === "rows" && i === row;
            return (
              <div
                key={r.label}
                className={`settings-card${focus ? " on" : ""}${r.kind === "info" ? " info" : ""}`}
                onClick={() => {
                  if (!selectable(r)) return;
                  setZone("rows");
                  setRow(i);
                  activate(r);
                }}
              >
                {focus && <span className="isl-corners" aria-hidden="true" />}
                <span className="settings-text">
                  <span className="settings-label">{r.label}</span>
                  {r.desc && <span className="settings-desc">{r.desc}</span>}
                </span>
                {r.kind === "toggle" && (
                  <span role="switch" aria-checked={r.on} aria-label={r.label} className={`switch${r.on ? " on" : ""}`}>
                    <span />
                  </span>
                )}
                {r.kind === "choice" && (
                  <span className="choice">
                    <span className="arrow">◀</span>
                    {r.value}
                    <span className="arrow">▶</span>
                  </span>
                )}
                {r.kind === "action" && <span className="card-btn">{r.button}</span>}
              </div>
            );
          })}
        </section>
      </div>

      {editing === "folders" && (
        <FolderEditor
          folders={folders}
          onSave={(f) => {
            onFolders(f);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      {editing === "keys" && (
        <KeysEditor
          keys={keys}
          onSave={(k) => {
            onKeys(k);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      {editing === "server" && (
        <ServerEditor
          server={server}
          onSave={(sv) => {
            onServer(sv);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      <footer className="hints">
        {zone === "rows" && rows[row]?.kind === "choice" && (
          <span className="hint">
            <span className="key">◀ ▶</span>Trocar
          </span>
        )}
        <span className="hint">
          <span className="key round primary">A</span>
          {zone === "nav" ? "Abrir" : "Alterar"}
        </span>
        <span className="hint">
          <span className="key round">B</span>Voltar
        </span>
      </footer>
    </div>
  );
}

function FolderEditor({ folders, onSave, onCancel }: { folders: store.Folders; onSave: (f: store.Folders) => void; onCancel: () => void }) {
  const [f, setF] = useState(folders);
  return (
    <div className="folder-editor">
      <label>
        Pasta das ROMs
        <input value={f.romsDir} onChange={(e) => setF({ ...f, romsDir: e.target.value })} />
      </label>
      <label>
        Mídias do ES-DE
        <input value={f.mediaDir} onChange={(e) => setF({ ...f, mediaDir: e.target.value })} />
      </label>
      <div className="row">
        <button type="button" className="primary" onClick={() => onSave(f)}>
          Salvar e ler de novo
        </button>
        <button type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

export type ScrapeStatus = { running: boolean; done: number; total: number; current: string; got: number; error?: string; review?: number };

function KeysEditor({ keys, onSave, onCancel }: { keys: store.ScraperKeys; onSave: (k: store.ScraperKeys) => void; onCancel: () => void }) {
  const [k, setK] = useState(keys);
  const igdb = (patch: Partial<store.ScraperKeys["igdb"]>) => setK({ ...k, igdb: { ...k.igdb, ...patch } });
  return (
    <div className="folder-editor">
      <label>
        Chave do SteamGridDB
        <input value={k.steamgriddb} onChange={(e) => setK({ ...k, steamgriddb: e.target.value.trim() })} />
      </label>
      <div className="row">
        <label>
          RetroAchievements: usuário
          <input value={k.raUser} onChange={(e) => setK({ ...k, raUser: e.target.value.trim() })} />
        </label>
        <label>
          Chave da API web
          <input value={k.ra} onChange={(e) => setK({ ...k, ra: e.target.value.trim() })} />
        </label>
      </div>
      <div className="row">
        <label>
          IGDB: Client ID
          <input value={k.igdb.clientId} onChange={(e) => igdb({ clientId: e.target.value.trim() })} />
        </label>
        <label>
          Client Secret
          <input type="password" value={k.igdb.clientSecret} onChange={(e) => igdb({ clientSecret: e.target.value.trim() })} />
        </label>
      </div>
      <div className="row">
        <button type="button" className="primary" onClick={() => onSave(k)}>
          Salvar
        </button>
        <button type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** O backup roda uma vez por dia: mais de dois dias sem um bom é sinal de que parou. */
const backupText = (ok: number | null, failed: number | null) => {
  if (!ok) return failed ? "O backup falhou. Veja o motivo no log do contêiner de backup" : "Ainda não configurado. O passo a passo está em docs/servidor.md";
  const last = `Último em ${new Date(ok).toLocaleDateString("pt-BR")} às ${store.formatClock(ok)}`;
  if (failed && failed > ok) return `${last}. Depois disso falhou: veja o log do contêiner de backup`;
  return Date.now() - ok > 2 * 86400000 ? `${last}. Parou de rodar: confira o contêiner de backup na VPS` : last;
};

const formatBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1).replace(".", ",")} GB`;
};

function ServerEditor({ server, onSave, onCancel }: { server: store.Server; onSave: (s: store.Server) => void; onCancel: () => void }) {
  const [sv, setSv] = useState(server);
  const [test, setTest] = useState("");
  const check = () => {
    setTest("Testando…");
    api
      .pingServer(sv.url.trim().replace(/\/+$/, ""), sv.token.trim())
      .then(() => setTest("Conectado: endereço e token certos"))
      .catch((e) => setTest(`Não conectou: ${e}`));
  };
  return (
    <div className="folder-editor">
      <label>
        Endereço do servidor
        <input value={sv.url} placeholder="https://203-0-113-7.sslip.io" onChange={(e) => setSv({ ...sv, url: e.target.value })} />
      </label>
      <label>
        Token (o API_TOKEN do .env da VPS)
        <input type="password" value={sv.token} onChange={(e) => setSv({ ...sv, token: e.target.value })} />
      </label>
      {test && <p className="setup-note">{test}</p>}
      <div className="row">
        <button type="button" className="primary" onClick={() => onSave(sv)}>
          Salvar
        </button>
        <button type="button" onClick={check}>
          Testar conexão
        </button>
        <button type="button" onClick={() => onSave({ url: "", token: "" })}>
          Desligar o servidor
        </button>
        <button type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
