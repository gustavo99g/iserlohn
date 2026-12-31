// node --test src/libsync.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY, allPlays, apply, learn, stage, toSend } from "./libsync.ts";
import type { Item, Local, Shared } from "./libsync.ts";

/** Um servidor de mentira com a mesma regra do de verdade: a mudança mais nova ganha. */
class Server {
  items = new Map<string, Item>();
  put(items: Item[]) {
    for (const i of items) if ((this.items.get(i.id)?.at_ms ?? -1) <= i.at_ms) this.items.set(i.id, i);
    // Como o Postgres: devolve os campos em outra ordem.
    return [...this.items.values()].map((i) => ({ at_ms: i.at_ms, item: JSON.parse(JSON.stringify(i.item), (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)), id: i.id }));
  }
}
class Device {
  local: Local = { favs: [], collections: [], plays: {} };
  shared: Shared = EMPTY;
  root: string;
  games: string[];
  constructor(root: string, games: string[]) {
    this.root = root;
    this.games = games;
  }
  p = (g: string) => `${this.root}/${g}.sfc`;
  present = () => new Set(this.games.map(this.p));
  note(now: number) {
    const found = Object.fromEntries(this.games.map((g) => [this.p(g), `snes-${g}`]));
    ({ local: this.local, shared: this.shared } = learn(this.local, this.shared, found, this.present()));
    this.shared = stage(this.local, this.shared, this.present(), this.root, now);
  }
  sync(s: Server, now: number, during?: () => void) {
    this.note(now);
    const sent = toSend(this.shared);
    const answer = s.put(sent);
    during?.();
    ({ local: this.local, shared: this.shared } = apply(this.local, this.shared, sent, answer, this.present(), this.root, now + 1));
    return sent.length;
  }
}
const coll = (games: string[]) => ({ id: "c1", name: "RPG", games, createdAt: 1 });

test("favorito vai, volta e some nos dois", () => {
  const s = new Server();
  const [a, b] = [new Device("/a", ["x", "y"]), new Device("/b", ["x", "y"])];
  a.local.favs = [a.p("x")];
  b.local.favs = [b.p("y")];
  a.sync(s, 10);
  b.sync(s, 20);
  a.sync(s, 30);
  assert.deepEqual([a.local.favs, b.local.favs.sort()], [[a.p("x"), a.p("y")], [b.p("x"), b.p("y")]]);
  b.local.favs = [b.p("y")];
  b.sync(s, 40);
  a.sync(s, 50);
  assert.deepEqual(a.local.favs, [a.p("y")]);
  assert.equal(a.sync(s, 60), 0, "nada mudou, nada a enviar");
});

test("a mudança mais nova ganha, mesmo enviada antes", () => {
  const s = new Server();
  const [a, b] = [new Device("/a", ["x"]), new Device("/b", ["x"])];
  a.local.favs = [a.p("x")];
  a.sync(s, 10);
  b.sync(s, 11);
  // b tira às 20 sem rede; a tira e põe de volta às 30 e envia; b envia só às 40.
  b.local.favs = [];
  b.note(20);
  a.local.favs = [];
  a.sync(s, 29);
  a.local.favs = [a.p("x")];
  a.sync(s, 30);
  b.sync(s, 40);
  assert.deepEqual(b.local.favs, [b.p("x")]);
});

test("coleção com jogo que este aparelho não tem", () => {
  const s = new Server();
  const [a, b] = [new Device("/a", ["x", "y"]), new Device("/b", ["x"])];
  a.local.collections = [coll([a.p("x"), a.p("y")])];
  a.sync(s, 10);
  b.sync(s, 20);
  assert.deepEqual(b.local.collections, [coll([b.p("x")])]);
  assert.equal(b.sync(s, 21), 0);
  // b tira o x: o y, que ele não tem, continua.
  b.local.collections = [coll([])];
  b.sync(s, 30);
  a.sync(s, 40);
  assert.deepEqual(a.local.collections, [coll([a.p("y")])]);
  // O y chega no b: entra na coleção sozinho, e não conta como "tirado".
  b.games = ["x", "y"];
  b.sync(s, 50);
  assert.deepEqual(b.local.collections, [coll([b.p("y")])]);
  a.local.collections = [];
  a.sync(s, 60);
  b.sync(s, 70);
  assert.deepEqual(b.local.collections, []);
  assert.equal(b.sync(s, 80), 0);
});

test("cartão fora ou com outro nome não tira nada", () => {
  const s = new Server();
  const a = new Device("/a", ["x"]);
  a.local.favs = [a.p("x")];
  a.local.collections = [coll([a.p("x")])];
  a.sync(s, 10);
  a.games = [];
  assert.equal(a.sync(s, 20), 0);
  // O mesmo jogo em outro caminho continua favorito, e dá para tirar por ele.
  a.root = "/novo";
  a.games = ["x"];
  a.shared.mirror["plays:/novo"] = { item: {}, at: 0 };
  a.sync(s, 30);
  const novo = "/novo/x.sfc";
  assert.ok(a.local.favs.includes(novo) || a.local.favs.includes("/a/x.sfc"));
  a.local.favs = a.local.favs.filter((p) => p !== novo);
  a.sync(s, 40);
  assert.deepEqual(a.local.favs, []);
  assert.deepEqual(s.items.get("fav:snes-x")?.item, { on: false });
});

test("mudança feita durante o envio não se perde", () => {
  const s = new Server();
  const a = new Device("/a", ["x", "y"]);
  a.local.favs = [a.p("x")];
  a.sync(s, 10, () => (a.local = { ...a.local, favs: [a.p("y")] }));
  assert.deepEqual(a.local.favs, [a.p("y")]);
  a.sync(s, 20);
  assert.deepEqual([s.items.get("fav:snes-x")?.item, s.items.get("fav:snes-y")?.item], [{ on: false }, { on: true }]);
});

test("servidor novo ou restaurado de um backup recebe tudo de novo", () => {
  const s = new Server();
  const a = new Device("/a", ["x"]);
  a.local.favs = [a.p("x")];
  a.sync(s, 10);
  const backup = new Map(s.items);
  a.local.favs = [];
  a.sync(s, 20);
  s.items = backup;
  a.sync(s, 30);
  assert.deepEqual(a.local.favs, []);
  assert.equal(a.sync(s, 40), 1);
  a.local.favs = [a.p("x")];
  a.sync(s, 50);
  s.items = new Map();
  a.sync(s, 60);
  a.sync(s, 70);
  assert.deepEqual(s.items.get("fav:snes-x")?.item, { on: true });
});

test("tempo de jogo soma os aparelhos sem contar duas vezes", () => {
  const s = new Server();
  const [a, b] = [new Device("/a", ["x"]), new Device("/b", ["x"])];
  a.local.plays = { [a.p("x")]: { system: "snes", totalMs: 100, lastAt: 5, sessions: 1 } };
  b.local.plays = { [b.p("x")]: { system: "snes", totalMs: 50, lastAt: 9, sessions: 2 } };
  a.sync(s, 10);
  b.sync(s, 20);
  a.sync(s, 30);
  const want = { system: "snes", totalMs: 150, lastAt: 9, sessions: 3 };
  assert.deepEqual(allPlays(a.local.plays, a.shared, "/a", a.present())[a.p("x")], want);
  assert.deepEqual(allPlays(b.local.plays, b.shared, "/b", b.present())[b.p("x")], want);
  assert.equal(a.sync(s, 40), 0);
});
