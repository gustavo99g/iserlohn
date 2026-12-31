// Favoritos, coleções e tempo de jogo iguais em todos os aparelhos. Só as contas, sem rede e sem
// tela, para dar para testar (libsync.test.ts). Quem chama é o useLibrarySync.
//
// O aparelho guarda caminhos de ROM; o servidor guarda o id do jogo (o mesmo dos saves), que é igual
// em qualquer aparelho. Cada item do servidor tem a hora da mudança e a mais nova ganha:
//   fav:<jogo>        { on }
//   coll:<id>         { name, games: [<jogo>], createdAt } ou { deleted: true }
//   plays:<aparelho>  { <jogo>: PlayRecord }: cada aparelho escreve só o seu; a tela soma todos
import type { Collection, PlayRecord } from "./store";

export type Item = { id: string; item: unknown; at_ms: number };
type Entry = { item: unknown; at: number };
export type Plays = Record<string, PlayRecord>;

/** O que o aparelho sabe do servidor. */
export type Shared = {
  /** Id de cada ROM que já passou por este aparelho, pelo caminho. */
  paths: Record<string, string>;
  /** O último estado combinado com o servidor. */
  mirror: Record<string, Entry>;
  /** Mudado aqui e ainda não enviado, com a hora da mudança. */
  dirty: Record<string, Entry>;
};
export const EMPTY: Shared = { paths: {}, mirror: {}, dirty: {} };

export type Local = { favs: string[]; collections: Collection[]; plays: Plays };
type SharedColl = { name: string; games: string[]; createdAt: number; deleted?: undefined } | { deleted: true };

/** Texto igual para o mesmo conteúdo: o Postgres devolve os campos em outra ordem. */
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join()}]`
    : v && typeof v === "object"
      ? `{${Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`)
          .join()}}`
      : JSON.stringify(v);
const same = (a: unknown, b: unknown) => canon(a) === canon(b);
const effective = (s: Shared, id: string) => (s.dirty[id] ?? s.mirror[id])?.item;
const asColl = (item: unknown) => item as SharedColl | undefined;

/** Caminhos de cada jogo: os que estão na biblioteca agora ou, sem nenhum, os que já estiveram. */
function pathsByKey(paths: Record<string, string>, present: Set<string>) {
  const live = new Map<string, string[]>();
  const gone = new Map<string, string[]>();
  for (const [path, key] of Object.entries(paths)) {
    const m = present.has(path) ? live : gone;
    const list = m.get(key);
    if (list) list.push(path);
    else m.set(key, [path]);
  }
  return new Map([...gone, ...live]);
}

/** Põe ou tira um jogo de uma lista de caminhos. Ao tirar, saem todos os caminhos dele. */
function setGame(list: string[], shared: Shared, key: string, on: boolean, byKey: Map<string, string[]>) {
  if (!on) return list.filter((p) => shared.paths[p] !== key);
  const mine = byKey.get(key) ?? [];
  return !mine.length || mine.some((p) => list.includes(p)) ? list : [...list, mine[0]];
}

/**
 * Jogos que apareceram agora na biblioteca (cartão novo, aparelho novo): recebem o que o servidor
 * já dizia deles. Sem isto, "não está nos favoritos daqui" pareceria "a pessoa tirou".
 */
export function learn(local: Local, shared: Shared, found: Record<string, string>, present: Set<string>): { local: Local; shared: Shared } {
  const fresh = Object.keys(found).filter((p) => !(p in shared.paths));
  if (!fresh.length) return { local, shared };
  const next = { ...shared, paths: { ...shared.paths, ...found } };
  let favs = local.favs;
  let collections = local.collections;
  // Só importam os jogos de que o servidor já disse algo. Na primeira leitura todos os jogos são
  // novos, e passar por cada um com cada coleção levava segundos.
  const named = new Set<string>();
  for (const id of [...Object.keys(next.mirror), ...Object.keys(next.dirty)]) if (id.startsWith("fav:")) named.add(id.slice(4));
  for (const c of collections) {
    const item = asColl(effective(next, `coll:${c.id}`));
    if (item && !item.deleted) for (const k of item.games) named.add(k);
    for (const p of c.games) if (next.paths[p]) named.add(next.paths[p]);
  }
  const keys = new Set(fresh.map((p) => found[p]).filter((k) => named.has(k)));
  if (!keys.size) return { local, shared: next };
  const byKey = pathsByKey(next.paths, present);
  for (const key of keys) {
    const fav = effective(next, `fav:${key}`) as { on: boolean } | undefined;
    if (fav) favs = setGame(favs, next, key, fav.on, byKey);
    const changed = collections.map((c) => {
      const item = asColl(effective(next, `coll:${c.id}`));
      if (!item || item.deleted) return c;
      const games = setGame(c.games, next, key, item.games.includes(key), byKey);
      return games === c.games ? c : { ...c, games };
    });
    if (changed.some((c, i) => c !== collections[i])) collections = changed;
  }
  return { local: { ...local, favs, collections }, shared: next };
}

/** Compara o aparelho com o último estado combinado e anota o que mudou aqui. */
export function stage(local: Local, shared: Shared, present: Set<string>, device: string, now: number): Shared {
  const dirty: Shared["dirty"] = {};
  const put = (id: string, item: unknown) => {
    const old = shared.dirty[id];
    dirty[id] = old && same(old.item, item) ? old : { item, at: now };
  };
  const byKey = pathsByKey(shared.paths, present);

  const favs = new Set(local.favs);
  for (const [key, paths] of byKey) {
    const on = paths.some((p) => favs.has(p));
    const was = (shared.mirror[`fav:${key}`]?.item as { on: boolean } | undefined)?.on ?? false;
    if (on !== was) put(`fav:${key}`, { on });
  }

  const here = new Set<string>();
  for (const c of local.collections) {
    const id = `coll:${c.id}`;
    here.add(id);
    const base = asColl(shared.mirror[id]?.item);
    const known = asColl(effective(shared, id));
    const inHere = new Set(c.games);
    const games = [...new Set(c.games.map((p) => shared.paths[p]).filter(Boolean))].filter((k) => byKey.get(k)?.some((p) => inHere.has(p)));
    // Jogos da coleção que nunca passaram por este aparelho continuam nela.
    if (known && !known.deleted) games.push(...known.games.filter((k) => !byKey.has(k)));
    const equal = base && !base.deleted && base.name === c.name && same([...base.games].sort(), [...games].sort());
    if (!equal) put(id, { name: c.name, games, createdAt: c.createdAt });
  }
  for (const id of new Set([...Object.keys(shared.mirror), ...Object.keys(shared.dirty)])) {
    if (!id.startsWith("coll:") || here.has(id)) continue;
    const base = asColl(shared.mirror[id]?.item);
    if (base && !base.deleted) put(id, { deleted: true });
  }

  const mine = ownPlays(local.plays, shared);
  const id = `plays:${device}`;
  if (Object.keys(mine).length && !same(mine, shared.mirror[id]?.item)) put(id, mine);
  // Nada novo desde a última conferida: o mesmo objeto, para ninguém gravar nem redesenhar à toa.
  const ids = Object.keys(dirty);
  if (ids.length === Object.keys(shared.dirty).length && ids.every((x) => dirty[x] === shared.dirty[x])) return shared;
  return { ...shared, dirty };
}

const add = (a: PlayRecord | undefined, b: PlayRecord): PlayRecord =>
  a ? { system: a.system, totalMs: a.totalMs + b.totalMs, lastAt: Math.max(a.lastAt, b.lastAt), sessions: a.sessions + b.sessions } : b;

/** O tempo deste aparelho, por jogo. */
function ownPlays(plays: Plays, shared: Shared): Plays {
  const out: Plays = {};
  for (const [path, p] of Object.entries(plays)) {
    const key = shared.paths[path];
    if (key) out[key] = add(out[key], p);
  }
  return out;
}

export const toSend = (shared: Shared): Item[] => Object.entries(shared.dirty).map(([id, e]) => ({ id, item: e.item, at_ms: e.at }));

/**
 * Aplica a resposta do servidor. `sent` é o que foi enviado; `local`, o aparelho como está agora: o
 * que mudou nele durante o envio continua valendo e vai na próxima.
 */
export function apply(local: Local, before: Shared, sent: Item[], answer: Item[], present: Set<string>, device: string, now: number): { local: Local; shared: Shared } {
  // O enviado já está no servidor: só é mudança nova o que difere dele.
  const agreed = { ...before.mirror };
  for (const s of sent) agreed[s.id] = { item: s.item, at: s.at_ms };
  const shared = stage(local, { ...before, mirror: agreed, dirty: {} }, present, device, now);
  const dirty = shared.dirty;
  const mirror: Shared["mirror"] = {};
  let changed = answer.length !== Object.keys(before.mirror).length;
  for (const a of answer) {
    const old = before.mirror[a.id];
    const kept = old && old.at === a.at_ms && same(old.item, a.item);
    mirror[a.id] = kept ? old : { item: a.item, at: a.at_ms };
    changed ||= !kept;
  }
  // Sem novidade nenhuma, volta o que já estava guardado.
  const idle = !changed && !Object.keys(dirty).length && !Object.keys(before.dirty).length;
  const next: Shared = idle ? before : { ...shared, mirror, dirty };
  const byKey = pathsByKey(next.paths, present);

  let favs = local.favs;
  let collections = local.collections;
  for (const { id, item, at_ms } of answer) {
    if (dirty[id]) continue;
    // Banco restaurado de um backup: o servidor voltou no tempo. Vale o daqui, que vai na próxima.
    if ((before.mirror[id]?.at ?? 0) > at_ms) continue;
    if (id.startsWith("fav:")) {
      favs = setGame(favs, next, id.slice(4), (item as { on: boolean }).on, byKey);
    } else if (id.startsWith("coll:")) {
      const cid = id.slice(5);
      const old = collections.find((c) => c.id === cid);
      const it = item as SharedColl;
      if (it.deleted) {
        if (old) collections = collections.filter((c) => c.id !== cid);
        continue;
      }
      // Os que ficam mantêm a ordem daqui; caminhos que o app nunca leu não são mexidos.
      const want = new Set(it.games);
      let games = (old?.games ?? []).filter((p) => !next.paths[p] || want.has(next.paths[p]));
      for (const key of it.games) games = setGame(games, next, key, true, byKey);
      const c = { id: cid, name: it.name, games, createdAt: it.createdAt };
      if (!old) collections = [...collections, c].sort((a, b) => a.createdAt - b.createdAt);
      else if (!same(old, c)) collections = collections.map((x) => (x.id === cid ? c : x));
    }
  }
  return { local: { ...local, favs, collections }, shared: next };
}

/** O tempo de jogo para mostrar: o deste aparelho mais o dos outros. */
export function allPlays(own: Plays, shared: Shared, device: string, present: Set<string>): Plays {
  const total = ownPlays(own, shared);
  for (const [id, e] of Object.entries(shared.mirror)) {
    if (!id.startsWith("plays:") || id === `plays:${device}`) continue;
    for (const [key, p] of Object.entries(e.item as Plays)) total[key] = add(total[key], p);
  }
  const out = { ...own };
  for (const path of present) {
    const p = total[shared.paths[path]];
    if (p) out[path] = p;
  }
  return out;
}

/** Os mesmos jogos com os mesmos números. */
export function samePlays(a: Plays, b: Plays) {
  if (a === b) return true;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => !!a[k] && a[k].totalMs === b[k].totalMs && a[k].lastAt === b[k].lastAt && a[k].sessions === b[k].sessions);
}
