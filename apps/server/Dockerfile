# Etapa 1: compila o servidor com a toolchain completa do Rust.
FROM rust:1-bookworm AS build
WORKDIR /src
COPY . .
RUN cargo build --release -p dusty-server

# Etapa 2: imagem final pequena, só com o binário.
FROM debian:bookworm-slim
COPY --from=build /src/target/release/dusty-server /usr/local/bin/dusty-server
ENV DATA_DIR=/data BIND=0.0.0.0:8080 RUST_LOG=dusty_server=info
VOLUME /data
EXPOSE 8080
CMD ["dusty-server"]
