-- Lista de desejos da loja (Explorar): os jogos do catálogo que você quer e ainda não tem.
-- `item` guarda o que o app precisa para mostrar sem o catálogo (nome, sistema, capa, ano).
CREATE TABLE wishlist (
    id       TEXT        PRIMARY KEY,
    item     JSONB       NOT NULL,
    device   TEXT        NOT NULL DEFAULT '',
    added_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
