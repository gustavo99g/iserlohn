# Servidor na VPS

O servidor guarda os saves de todos os aparelhos, com histórico, a lista de desejos da loja, os favoritos, as coleções e o tempo de jogo. Ele roda na VPS com Docker: Postgres, o servidor (Rust + Axum) e, se você quiser, o backup diário no Google Drive.

O servidor atende só em `127.0.0.1:8099` (`SERVER_PORT`), nunca direto na internet, e todo pedido precisa do `API_TOKEN`. O HTTPS fica com um proxy na frente:

- **VPS que já tem outros serviços** (com nginx, Caddy ou Traefik nas portas 80 e 443): um domínio do proxy que já existe aponta para `127.0.0.1:8099`. Veja [Junto com outros serviços](#junto-com-outros-serviços).
- **VPS só do Iserlohn**: o Caddy deste compose (perfil `https`) cuida das portas 80 e 443 e do certificado.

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
| `SERVER_PORT` | Porta do servidor em `127.0.0.1` (padrão 8099). Troque se já estiver em uso |
| `DOMAIN` | Só com o perfil `https`: endereço da VPS. Sem domínio próprio, use o IP com sslip.io: `203.0.113.7` vira `203-0-113-7.sslip.io` |
| `SAVE_HISTORY` | Quantas versões de cada save ficam no histórico (padrão 10) |

O `docker compose ps` mostra o servidor como `healthy` quando ele responde e fala com o banco. Ele roda com um usuário sem privilégios (uid 10001), que passa a ser o dono de `./data/saves`: para mexer nos arquivos à mão, use `sudo`.

Depois:

```bash
docker compose up -d --build
curl http://127.0.0.1:8099/health    # responde "ok"
```

Falta o HTTPS: escolha um dos dois jeitos abaixo.

### Junto com outros serviços

Não suba o perfil `https`: as portas 80 e 443 já são do proxy da VPS. Crie nele um endereço para o Iserlohn (um subdomínio, como `iserlohn.seudominio.com`, ou o IP com sslip.io) apontando para `127.0.0.1:8099`. Libere o tamanho do corpo do pedido (cartões do PS2 têm 8 MB; o servidor aceita até 64 MB).

Caddy (Caddyfile):

```
iserlohn.seudominio.com {
    reverse_proxy 127.0.0.1:8099
}
```

nginx (com o certificado do certbot):

```
server {
    server_name iserlohn.seudominio.com;
    client_max_body_size 64m;
    location / { proxy_pass http://127.0.0.1:8099; }
    # listen 443 ssl e os certificados: o certbot --nginx preenche
}
```

Traefik (rótulos no serviço `server`, se o Traefik estiver em Docker na mesma rede): use `traefik.http.routers.iserlohn.rule=Host(...)` e `traefik.http.services.iserlohn.loadbalancer.server.port=8080`.

Se o proxy roda em Docker (não no sistema), `127.0.0.1` é o contêiner dele, não a VPS: ponha o proxy e o `server` numa rede Docker em comum e aponte para `server:8080`, ou use o IP do host (`172.17.0.1`).

Não mexa no firewall da VPS: as portas 80 e 443 já estão abertas para os outros serviços, e a 8099 não precisa abrir.

### VPS só do Iserlohn

```bash
docker compose --profile https up -d
curl https://<DOMAIN>/health
```

O Caddy pede o certificado HTTPS sozinho na primeira vez. As portas 80 e 443 precisam estar liberadas no firewall da VPS.

Sem `API_TOKEN` o servidor não sobe. Para testes locais, `ALLOW_NO_TOKEN=1` libera o servidor sem token.

## Ligar no app

No app: **Configurações → Servidor e saves → Servidor**.

- Endereço: `https://` e o endereço do passo do HTTPS
- Token: o `API_TOKEN`
- **Testar conexão** confere os dois antes de salvar.

O nome do aparelho (mesma seção) aparece no histórico e na tela de conflito, para saber de onde veio cada save.

## Backup no Google Drive

O backup é um contêiner à parte (perfil `backup`). Uma vez por dia, na hora `BACKUP_HOUR` (fuso `TZ`), ele:

- grava um `pg_dump` do banco em `<BACKUP_REMOTE>/db/iserlohn-AAAA-MM-DD.sql.gz` e apaga os de mais de `BACKUP_DAYS` dias;
- espelha a pasta de saves em `<BACKUP_REMOTE>/saves`. O que sai do espelho vai para `<BACKUP_REMOTE>/apagados/AAAA-MM-DD`, então nada some na hora. As pastas de `apagados` com mais de `DELETED_DAYS` dias (padrão 90; `0` guarda para sempre) são limpas.

O app mostra em **Configurações → Servidor e saves → Backup do servidor** quando foi o último que deu certo, e avisa se ele falhou ou parou. O backup anota isso em `./data/backup`.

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

O banco precisa estar vazio, e o servidor parado: quando ele sobe, cria as tabelas, e o backup não entra por cima. O `rclone` roda pelo contêiner do backup, que já tem o acesso ao Drive.

```bash
docker compose stop server backup

# Os saves e o banco, do Drive para a VPS
docker compose run --rm -v "$PWD/data:/restore" backup rclone copy drive:iserlohn/saves /restore/saves
docker compose run --rm -v "$PWD:/restore" backup rclone copy drive:iserlohn/db/iserlohn-AAAA-MM-DD.sql.gz /restore

# Um banco vazio no lugar do atual (isto apaga o que está nele)
docker compose up -d --wait postgres
docker compose exec postgres dropdb -U iserlohn --if-exists iserlohn
docker compose exec postgres createdb -U iserlohn iserlohn
gunzip -c iserlohn-AAAA-MM-DD.sql.gz | docker compose exec -T postgres psql -U iserlohn -v ON_ERROR_STOP=1 iserlohn

docker compose --profile backup up -d
```

## Atualizar

```bash
git pull
docker compose up -d --build
```

Com o backup ligado, atualize também ele: `docker compose --profile backup up -d --build`.

As migrações do banco rodam sozinhas quando o servidor sobe.

## API

Todas as rotas, menos `/health` e `/health/db`, pedem `Authorization: Bearer <API_TOKEN>`.

| Rota | O que faz |
|---|---|
| `GET /health` | `ok` |
| `GET /health/db` | `ok` se o banco também responde |
| `GET /auth/check` | Confere o token |
| `GET /saves` | A versão mais recente de cada save e state de todos os jogos |
| `GET /games/{id}/saves?kind=save` | Histórico de um jogo |
| `POST /games/{id}/saves?base_hash=...` | Envia uma versão. `409` com a versão atual se o `base_hash` não bater |
| `GET /games/{id}/saves/latest` | A versão mais recente |
| `GET /games/{id}/saves/{hash}/file` | O arquivo de uma versão |
| `POST /games/{id}/saves/{hash}/restore` | Volta uma versão antiga (ela vira a mais recente) |
| `GET /wishlist`, `PUT /wishlist/{id}`, `DELETE /wishlist/{id}` | Lista de desejos |
| `GET /library`, `PUT /library` | Favoritos, coleções e tempo de jogo. O `PUT` recebe os itens que mudaram (`id`, `item`, `at_ms`), a mudança mais nova ganha, e devolve a lista toda |
| `GET /backup` | Quando o backup deu certo e quando falhou pela última vez |

O id do jogo é `sistema-nome` (por exemplo `snes-chrono-trigger`), a partir do nome do arquivo, para o mesmo jogo bater entre aparelhos.
