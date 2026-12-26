# syntax=docker/dockerfile:1
# Etapa 1: compila o servidor com a toolchain completa do Rust. Os caches ficam no Docker da VPS:
# atualizar recompila só o que mudou.
FROM rust:1-bookworm AS build
WORKDIR /src
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/src/target \
    cargo build --release --locked -p iserlohn-server && cp target/release/iserlohn-server /iserlohn-server

# Etapa 2: imagem final pequena, só com o binário.
FROM debian:bookworm-slim
RUN useradd --system --uid 10001 --no-create-home iserlohn
COPY --from=build /iserlohn-server /usr/local/bin/iserlohn-server
COPY apps/server/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh
ENV DATA_DIR=/data BIND=0.0.0.0:8080 RUST_LOG=iserlohn_server=info
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["entrypoint.sh"]
CMD ["iserlohn-server"]
