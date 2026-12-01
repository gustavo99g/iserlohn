# Servidor na VPS

O servidor guarda os saves de todos os aparelhos, com histórico, e a lista de desejos da loja. Ele roda na VPS com Docker: Postgres, o servidor (Rust + Axum), o Caddy na frente para o HTTPS e, se você quiser, o backup diário no Google Drive.

Só o Caddy fica aberto na internet (portas 80 e 443). O servidor atende apenas na rede interna do Docker, e todo pedido precisa do `API_TOKEN`.

## Subir

Na VPS, com Docker e o plugin compose instalados:

```bash
git clone https://github.com/gustavo99g/iserlohn.git
cd iserlohn
cp .env.example .env
```

No `.env`, preencha:

| Variável | O que é |
|---|---|
| `POSTGRES_PASSWORD` | Senha do banco. Qualquer texto longo |
| `API_TOKEN` | Senha do servidor, a mesma que vai no app. Gere com `openssl rand -hex 32` |
| `DOMAIN` | Endereço da VPS. Sem domínio próprio, use o IP com sslip.io: `203.0.113.7` vira `203-0-113-7.sslip.io` |
| `SAVE_HISTORY` | Quantas versões de cada save ficam no histórico (padrão 10) |

Depois:

```bash
docker compose up -d --build
curl https://<DOMAIN>/health      # responde "ok"
```

O Caddy pede o certificado HTTPS sozinho na primeira vez. As portas 80 e 443 precisam estar liberadas no firewall da VPS.

Sem `API_TOKEN` o servidor não sobe. Para testes locais, `ALLOW_NO_TOKEN=1` libera o servidor sem token.

## Ligar no app

No app: **Configurações → Servidor e saves → Servidor**.

- Endereço: `https://<DOMAIN>`
- Token: o `API_TOKEN`
- **Testar conexão** confere os dois antes de salvar.

O nome do aparelho (mesma seção) aparece no histórico e na tela de conflito, para saber de onde veio cada save.

## Backup no Google Drive

O backup é um contêiner à parte (perfil `backup`). Uma vez por dia, na hora `BACKUP_HOUR` (fuso `TZ`), ele:

- grava um `pg_dump` do banco em `<BACKUP_REMOTE>/db/iserlohn-AAAA-MM-DD.sql.gz` e apaga os de mais de `BACKUP_DAYS` dias;
- espelha a pasta de saves em `<BACKUP_REMOTE>/saves`. O que sai do espelho vai para `<BACKUP_REMOTE>/apagados/AAAA-MM-DD`, então nada some de vez.

### Criar o acesso ao Drive

A VPS não tem navegador, então a autorização é feita no seu computador:

1. No computador, instale o rclone e rode `rclone authorize "drive"`. O navegador abre, você entra na conta Google e o terminal mostra um token (um JSON).
2. Na VPS: `docker compose run --rm backup rclone config`.
3. Crie um remote novo chamado `drive`, tipo `drive`, deixe `client_id` e `client_secret` em branco, escopo `1` (acesso total) e responda **não** a "Use web browser to automatically authenticate". Cole o token do passo 1.
4. A configuração fica em `./rclone/rclone.conf`, fora do Git.

Depois:

```bash
docker compose --profile backup up -d --build
docker compose run --rm backup backup.sh     # um backup agora, para conferir
```

### Restaurar

```bash
rclone copy drive:iserlohn/saves ./data/saves
rclone copy drive:iserlohn/db/iserlohn-AAAA-MM-DD.sql.gz .
gunzip -c iserlohn-AAAA-MM-DD.sql.gz | docker compose exec -T postgres psql -U iserlohn iserlohn
```

Restaure num banco vazio (`docker compose down -v` apaga o atual).

## Atualizar

```bash
git pull
docker compose up -d --build
```

As migrações do banco rodam sozinhas quando o servidor sobe.

## API

Todas as rotas, menos `/health`, pedem `Authorization: Bearer <API_TOKEN>`.

| Rota | O que faz |
|---|---|
| `GET /health` | `ok` |
| `GET /auth/check` | Confere o token |
| `GET /saves` | A versão mais recente de cada save e state de todos os jogos |
| `GET /games/{id}/saves?kind=save` | Histórico de um jogo |
| `POST /games/{id}/saves?base_hash=...` | Envia uma versão. `409` com a versão atual se o `base_hash` não bater |
| `GET /games/{id}/saves/latest` | A versão mais recente |
| `GET /games/{id}/saves/{hash}/file` | O arquivo de uma versão |
| `POST /games/{id}/saves/{hash}/restore` | Volta uma versão antiga (ela vira a mais recente) |
| `GET /wishlist`, `PUT /wishlist/{id}`, `DELETE /wishlist/{id}` | Lista de desejos |

O id do jogo é `sistema-nome` (por exemplo `snes-chrono-trigger`), a partir do nome do arquivo, para o mesmo jogo bater entre aparelhos.
