-- Favoritos, coleções e tempo de jogo, para serem iguais em todos os aparelhos e sobreviverem a
-- uma reinstalação. Cada linha é um item: `fav:<jogo>`, `coll:<id>` ou `plays:<aparelho>`.
-- `at_ms` é quando o aparelho mudou o item: a mudança mais nova ganha.
CREATE TABLE library_items (
    id      TEXT   PRIMARY KEY,
    item    JSONB  NOT NULL,
    at_ms   BIGINT NOT NULL,
    device  TEXT   NOT NULL DEFAULT ''
);

-- As versões passam a ser ordenadas pelo `id` (a ordem de chegada). O `created_at` é a hora em
-- que o pedido começou e pode sair de ordem com dois envios juntos ou o relógio acertado.
DROP INDEX saves_game_kind_created;
CREATE INDEX saves_game_kind_id ON saves (game_id, kind, slot, id DESC);
