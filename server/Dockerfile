# The context is the root of the project. Without a target this builds from source: see
# compose.yaml. The published image is the target "release", which takes ready binaries.
FROM debian:bookworm-slim AS base
RUN useradd --system --uid 10001 --home-dir /data --shell /usr/sbin/nologin folium \
    && install -d -o 10001 -g 10001 -m 700 /data
ENV FOLIUM_SERVER_LISTEN=0.0.0.0:8087 FOLIUM_SERVER_DATA=/data
USER 10001:10001
VOLUME /data
EXPOSE 8087
ENTRYPOINT ["folium-server"]

FROM base AS release
ARG TARGETARCH
COPY --chmod=755 server/binaries/${TARGETARCH}/folium-server /usr/local/bin/folium-server

FROM rust:1.97-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY common common
COPY server server
# The lock file covers the whole project, so every member needs its manifest. The app is
# not built here: empty sources stand in for it.
COPY client/src-tauri/Cargo.toml client/src-tauri/
COPY client/plugins/page-picture/Cargo.toml client/plugins/page-picture/
COPY client/plugins/phone-sync/Cargo.toml client/plugins/phone-sync/
RUN for member in client/src-tauri client/plugins/page-picture client/plugins/phone-sync; do \
        mkdir -p $member/src && touch $member/src/lib.rs $member/src/main.rs \
        && echo 'fn main() {}' > $member/build.rs; \
    done \
    && cargo build --release --locked -p folium-server

FROM base AS source
COPY --from=build /src/target/release/folium-server /usr/local/bin/folium-server
