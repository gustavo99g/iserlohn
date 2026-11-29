// Configurações, navegáveis pelo controle: ▲▼ escolhe, ◀▶ ou A muda, B volta.
import { useEffect, useRef, useState } from "react";
import { CORE_OPTIONS, SYSTEMS } from "./systems";
import * as store from "./store";
import { Action, useInput } from "./useInput";
import type { Sound } from "./sound";

type Row = { label: string; value?: string; note?: string; change?: (d: number) => void; act?: () => void };

const onOff = (v: boolean) => (v ? "Ligado" : "Desligado");
const SORTS: store.Sort[] = ["az", "played", "recent"];
const SAVER_MINUTES = [0, 1, 3, 5, 10];
const cycle = <T,>(list: T[], cur: T, d: number) => list[(list.indexOf(cur) + d + list.length) % list.length];

export function Settings({
  prefs,
  folders,
  scanning,
  lastScan,
  onPrefs,
  onFolders,
  onRescan,
  onDebug,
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
  onClose: () => void;
  sound: (s: Sound) => void;
}) {
  const [index, setIndex] = useState(0);
  const [editing, setEditing] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<store.Prefs>) => onPrefs({ ...prefs, ...patch });

  const rows: Row[] = [
    { label: "Som da navegação", value: onOff(prefs.sounds), change: () => set({ sounds: !prefs.sounds }) },
    { label: "Vibração ao navegar", value: onOff(prefs.haptics), change: () => set({ haptics: !prefs.haptics }) },
    { label: "Vídeo de prévia com som", value: onOff(prefs.videoSound), change: () => set({ videoSound: !prefs.videoSound }) },
    {
      label: "Proteção de tela",
      value: prefs.screensaver ? `depois de ${prefs.screensaver} min` : "Desligada",
      change: (d) => set({ screensaver: cycle(SAVER_MINUTES, prefs.screensaver, d) }),
    },
    { label: "Mostrar jogos escondidos", value: onOff(prefs.showHidden), change: () => set({ showHidden: !prefs.showHidden }) },
    { label: "Ordem dos jogos", value: store.SORT_LABEL[prefs.sort], change: (d) => set({ sort: cycle(SORTS, prefs.sort, d) }) },
    ...SYSTEMS.filter((s) => s.launcher.kind === "retroarch" && (CORE_OPTIONS[s.id]?.length ?? 0) > 1).map((s): Row => {
      const options = CORE_OPTIONS[s.id];
      const cur = prefs.cores[s.id] ?? (s.launcher.kind === "retroarch" ? s.launcher.core : options[0]);
      return {
        label: `Core do ${s.name}`,
        value: cur,
        note: cur === options[0] ? "padrão" : "o core precisa estar instalado no RetroArch",
        change: (d) => {
          const next = cycle(options, cur, d);
          const cores = { ...prefs.cores };
          if (next === options[0]) delete cores[s.id];
          else cores[s.id] = next;
          set({ cores });
        },
      };
    }),
    { label: "Pastas", value: folders.romsDir || "não definida", note: "A para editar (pelo toque)", act: () => setEditing(true) },
    {
      label: "Ler a biblioteca de novo",
      value: scanning ? "Lendo..." : lastScan ? `lida ${new Date(lastScan).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "",
      act: onRescan,
    },
    { label: "Ferramentas de teste", act: onDebug },
  ];

  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);

  useInput((a: Action) => {
    if (editing) return;
    const row = rows[index];
    if (a === "up" || a === "down") {
      const i = Math.min(rows.length - 1, Math.max(0, index + (a === "up" ? -1 : 1)));
      if (i !== index) sound("move");
      setIndex(i);
    } else if ((a === "left" || a === "right") && row.change) {
      sound("move");
      row.change(a === "left" ? -1 : 1);
    } else if (a === "a") {
      sound("ok");
      if (row.act) row.act();
      else row.change?.(1);
    } else if (a === "b" || a === "start") {
      sound("back");
      onClose();
    }
  });

  return (
    <div className="screen settings">
      <header className="topbar">
        <span className="brand">Configurações</span>
      </header>
      <div className="settings-list" ref={listRef}>
        {rows.map((r, i) => (
          <button
            key={r.label}
            type="button"
            className={`setting${i === index ? " on" : ""}`}
            onClick={() => (i === index ? (r.act ? r.act() : r.change?.(1)) : setIndex(i))}
          >
            {i === index && <span className="isl-corners" aria-hidden="true" />}
            <span className="setting-label">{r.label}</span>
            {r.note && i === index && <span className="setting-note">{r.note}</span>}
            {r.value !== undefined && (
              <span className="setting-value">
                {r.change && "◀ "}
                {r.value}
                {r.change && " ▶"}
              </span>
            )}
          </button>
        ))}
      </div>
      {editing && (
        <FolderEditor
          folders={folders}
          onSave={(f) => {
            onFolders(f);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
      <footer className="hints">
        <span className="hint">
          <span className="key">▲ ▼</span>Escolher
        </span>
        <span className="hint">
          <span className="key">◀ ▶</span>Mudar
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
