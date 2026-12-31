import assert from "node:assert/strict";
import { test } from "node:test";
import { reuse } from "./reuse.ts";
import { rowsAround, rowsInView } from "./rows.ts";
import { mergeWishes } from "./wishes.ts";

const game = (path: string, extra = {}) => ({ path, stem: path, media: { extras: [] }, meta: null, ...extra });
const lib = () => [
  { id: "snes", games: [game("/a"), game("/b")] },
  { id: "gba", games: [game("/c", { meta: { name: "C", rating: 0.5 } })] },
];

test("leitura igual devolve a própria biblioteca antiga", () => {
  const old = lib();
  assert.equal(reuse(old, lib()), old);
  // O Rust manda `null` onde o cache não tem o campo: é o mesmo jogo.
  const fresh = lib();
  delete (fresh[0].games[0] as { meta?: unknown }).meta;
  assert.equal(reuse(old, fresh), old);
});

test("só o jogo que mudou vira outro objeto", () => {
  const old = lib();
  const fresh = lib();
  fresh[0].games[1] = game("/b", { media: { extras: [], cover: "/b.png" } });
  const next = reuse(old, fresh);
  assert.notEqual(next, old);
  assert.equal(next[1], old[1]);
  assert.equal(next[0].games[0], old[0].games[0]);
  assert.equal(next[0].games[1].media.cover, "/b.png");
});

test("jogo novo, jogo tirado e ordem trocada aparecem", () => {
  const old = lib();
  const more = lib();
  more[1].games.push(game("/d") as never);
  assert.equal(reuse(old, more)[1].games.length, 2);
  const less = lib();
  less[0].games.pop();
  assert.equal(reuse(old, less)[0].games.length, 1);
  const swapped = lib();
  swapped[0].games.reverse();
  assert.deepEqual(reuse(old, swapped)[0].games.map((g) => g.path), ["/b", "/a"]);
});

test("arte trocada no mesmo caminho conta como mudança", () => {
  const old = lib();
  const next = reuse(old, lib(), "/a");
  assert.notEqual(next, old);
  assert.notEqual(next[0].games[0], old[0].games[0]);
  assert.equal(next[0].games[1], old[0].games[1]);
});

test("as linhas montadas cobrem a tela inteira em qualquer rolagem", () => {
  const [step, height] = [200, 530];
  const fits = Math.ceil(height / step) + 1;
  for (let top = 0; top < 5000; top += 37) {
    const v = rowsInView(top, step, fits);
    assert.ok(v.from * step <= top && v.to * step >= top + height, `rolagem ${top}`);
  }
  // Com a linha em foco encostada em cima ou embaixo da tela.
  for (const at of [0, 1, 7, 90]) {
    const v = rowsAround(at, fits);
    assert.ok(v.from * step <= Math.max(0, (at + 1) * step - height));
    assert.ok(v.to * step >= at * step + height);
  }
});

test("desejo mudado enquanto o servidor respondia não se perde", () => {
  const w = (id: string, addedAt: number) => ({ game: { id }, addedAt }) as never;
  const ids = (l: { game: { id: string } }[]) => l.map((x) => x.game.id);
  // "novo" ainda não subiu; "tirado" saiu daqui e o servidor não sabe; "outro" foi tirado em outro aparelho.
  const out = mergeWishes([w("velho", 1), w("tirado", 2)], [w("novo", 3), w("velho", 1), w("outro", 0)], { novo: "add", tirado: "remove" });
  assert.deepEqual(ids(out), ["novo", "velho"]);
});
