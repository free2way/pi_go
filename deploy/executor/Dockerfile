ARG GO_VERSION=1.26.12

FROM golang:${GO_VERSION}-alpine3.23 AS docker-cli-build

ARG DOCKER_CLI_COMMIT=f415da838bed6a0e12ca6cb86ba198fdac6beb9c
RUN apk add --no-cache bash git
WORKDIR /go/src/github.com/docker/cli
RUN git init \
  && git remote add origin https://github.com/docker/cli.git \
  && git fetch --depth 1 origin "${DOCKER_CLI_COMMIT}" \
  && git checkout --detach FETCH_HEAD
RUN CGO_ENABLED=0 TARGET=/out VERSION=29.9.0 ./scripts/build/binary

FROM node:22.24.0-alpine3.24

ARG CURL_VERSION=8.23.0-r0
ARG EXPAT_VERSION=2.11.0-r0
ARG OPENSSL_VERSION=3.5.10-r0

RUN apk upgrade --no-cache \
  && echo "@curlfix https://dl-cdn.alpinelinux.org/alpine/edge/main" >> /etc/apk/repositories \
  && apk add --no-cache bash git \
    "curl@curlfix=${CURL_VERSION}" \
    "libcurl@curlfix=${CURL_VERSION}" \
    "libexpat=${EXPAT_VERSION}" \
    "libcrypto3@curlfix=${OPENSSL_VERSION}" \
    "libssl3@curlfix=${OPENSSL_VERSION}" \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
  && mkdir -p /data \
  && chown node:node /data

COPY --from=docker-cli-build /out/docker /usr/local/bin/docker

WORKDIR /app
COPY --chown=node:node --chmod=0644 server.mjs ./server.mjs
COPY --chown=node:node --chmod=0644 release-gateway.mjs ./release-gateway.mjs

USER node
EXPOSE 3300
CMD ["node", "/app/server.mjs"]
