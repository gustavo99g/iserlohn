-- Cada linha é uma versão de save de um jogo.
CREATE TABLE saves (
    id          BIGSERIAL PRIMARY KEY,
    game_id     TEXT        NOT NULL,
    hash        TEXT        NOT NULL,
    parent_hash TEXT,
    size        BIGINT      NOT NULL,
    device      TEXT        NOT NULL,
    emulator    TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX saves_game_created ON saves (game_id, created_at DESC);
