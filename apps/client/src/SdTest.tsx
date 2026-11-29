import { useState } from "react";
import * as api from "./api";
import { useStored } from "./useStored";

// Teste de risco do começo da 0.2: ler as ROMs do cartão SD, ler as mídias do ES-DE
// na memória interna e abrir um jogo de PS1 no DuckStation.

const ESDE_MEDIA = "/storage/emulated/0/ES-DE/downloaded_media";
const DUCKSTATION = "com.github.stenzek.duckstation";

/** "/storage/1234-ABCD/games/psx/jogo.chd" -> content://.../document/1234-ABCD%3Agames%2Fpsx%2Fjogo.chd */
function documentUri(path: string) {
  const m = path.match(/^\/storage\/emulated\/0\/(.*)$/) ?? path.match(/^\/storage\/([^/]+)\/(.*)$/);
  if (!m) return "";
  const [volume, rel] = m.length === 2 ? ["primary", m[1]] : [m[1], m[2]];
  return `content://com.android.externalstorage.documents/document/${encodeURIComponent(`${volume}:${rel}`)}`;
}

export function SdTest() {
  const [log, setLog] = useState<string[]>([]);
  const [sdRoot, setSdRoot] = useStored("sdRoot", "");
  const [romsDir, setRomsDir] = useStored("romsDir", "");
  const [mediaRoot, setMediaRoot] = useStored("esdeMedia", ESDE_MEDIA);
  const [systems, setSystems] = useState<api.SystemFolder[]>([]);
  const [psxRom, setPsxRom] = useStored("psxRom", "");
  const [dsActivity, setDsActivity] = useStored("dsActivity", ".EmulationActivity");

  const add = (line: string) => setLog((l) => [...l, line]);
  const step = async (label: string, fn: () => Promise<string>) => {
    try {
      add(`OK  ${label}: ${await fn()}`);
    } catch (e) {
      add(`ERRO ${label}: ${e}`);
    }
  };

  const findSd = () =>
    step("Volumes", async () => {
      const vols = await api.listVolumes();
      vols.forEach((v) =>
        add(`    ${v.description} · ${v.path || "(sem caminho)"} · ${v.removable ? "removível" : "interno"} · ${v.state}`),
      );
      const sd = vols.find((v) => v.removable && v.path);
      if (sd) {
        setSdRoot(sd.path);
        if (!romsDir) setRomsDir(`${sd.path}/games`);
      }
      return sd ? `SD em ${sd.path}` : "nenhum cartão SD com caminho";
    });

  const readRoms = () =>
    step(`ROMs em ${romsDir}`, async () => {
      const list = await api.scanRoms(romsDir);
      setSystems(list);
      list.forEach((s) => add(`    ${s.system}: ${s.count} · ${s.sample.slice(0, 2).join(" | ")}`));
      const psx = list.find((s) => s.system === "psx");
      if (psx && psx.sample.length && !psxRom) setPsxRom(`${psx.path}/${psx.sample[0]}`);
      const total = list.reduce((n, s) => n + s.count, 0);
      return `${list.length} sistemas, ${total} itens`;
    });

  const readMedia = () =>
    step(`Mídias em ${mediaRoot}`, async () => {
      const dirs = (await api.listDir(mediaRoot)).filter((d) => d.isDir);
      // Para o primeiro sistema que também existe no SD, mostra as pastas de mídia e quantos arquivos têm.
      const sys = dirs.find((d) => systems.some((s) => s.system === d.name)) ?? dirs[0];
      if (sys) {
        const kinds = (await api.listDir(`${mediaRoot}/${sys.name}`)).filter((d) => d.isDir);
        for (const k of kinds) {
          const files = await api.listDir(`${mediaRoot}/${sys.name}/${k.name}`);
          add(`    ${sys.name}/${k.name}: ${files.length} arquivos · ${files[0]?.name ?? ""}`);
        }
      }
      return `${dirs.length} sistemas com mídia (${dirs.map((d) => d.name).slice(0, 8).join(", ")})`;
    });

  const openDuck = (mode: "path" | "uri") =>
    step(`DuckStation (${mode === "path" ? "caminho" : "content URI"})`, async () => {
      const boot = mode === "path" ? psxRom : documentUri(psxRom);
      if (!boot) throw "caminho da ROM inválido";
      add(`    bootPath = ${boot}`);
      await api.launchIntent({
        packageName: DUCKSTATION,
        activity: dsActivity,
        extras: { bootPath: boot },
        romPath: psxRom,
      });
      return "aberto, veja se o jogo começou";
    });

  return (
    <section>
      <h2>Teste 0.2: SD, ES-DE e DuckStation</h2>
      <p className="muted">
        Faça na ordem. Libere antes o "Acesso a todos os arquivos" lá embaixo. No fim, toque em Copiar resultado
        e cole na conversa.
      </p>

      <button onClick={findSd}>1. Achar o cartão SD</button>
      <label>
        Raiz do SD <input value={sdRoot} placeholder="/storage/XXXX-XXXX" onChange={(e) => setSdRoot(e.target.value)} />
      </label>
      <label>
        Pasta das ROMs{" "}
        <input value={romsDir} placeholder="/storage/XXXX-XXXX/games" onChange={(e) => setRomsDir(e.target.value)} />
      </label>
      <button onClick={readRoms}>2. Ler as ROMs do SD</button>

      <label>
        Mídias do ES-DE <input value={mediaRoot} onChange={(e) => setMediaRoot(e.target.value)} />
      </label>
      <button onClick={readMedia}>3. Ler as mídias do ES-DE</button>

      <label>
        ROM de PS1 <input value={psxRom} onChange={(e) => setPsxRom(e.target.value)} />
      </label>
      <label>
        Activity do DuckStation <input value={dsActivity} onChange={(e) => setDsActivity(e.target.value)} />
      </label>
      <button onClick={() => openDuck("path")}>4a. Abrir no DuckStation pelo caminho</button>
      <button onClick={() => openDuck("uri")}>4b. Abrir no DuckStation por content URI</button>

      {log.length > 0 && (
        <>
          <button
            className="primary"
            onClick={() => navigator.clipboard.writeText(log.join("\n")).then(() => add("(copiado)"))}
          >
            Copiar resultado
          </button>
          <button onClick={() => setLog([])}>Limpar</button>
          <pre>{log.join("\n")}</pre>
        </>
      )}
    </section>
  );
}
