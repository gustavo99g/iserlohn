-- 0.5: saves e states por jogo, com o nome do arquivo e o tempo de jogo de quem enviou.
-- `kind` é 'save' (save do jogo, com histórico) ou 'state' (save state, só o mais recente de
-- cada `slot`). `file_name` é o nome do arquivo no aparelho que enviou, para o outro aparelho
-- gravar com a mesma extensão.
ALTER TABLE saves
    ADD COLUMN kind      TEXT   NOT NULL DEFAULT 'save',
    ADD COLUMN slot      TEXT   NOT NULL DEFAULT '',
    ADD COLUMN file_name TEXT   NOT NULL DEFAULT '',
    ADD COLUMN play_ms   BIGINT,
    -- Por que a versão entrou: session (fim de sessão), offline (jogado sem rede), conflict
    -- (descartada no conflito), restore (restaurada do histórico).
    ADD COLUMN reason    TEXT   NOT NULL DEFAULT 'session';

DROP INDEX saves_game_created;
CREATE INDEX saves_game_kind_created ON saves (game_id, kind, slot, created_at DESC);

-- Nome e sistema de cada jogo, para o histórico e o painel mostrarem algo legível.
CREATE TABLE games (
    game_id    TEXT        PRIMARY KEY,
    title      TEXT        NOT NULL DEFAULT '',
    system     TEXT        NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
