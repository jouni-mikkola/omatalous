# syntax=docker/dockerfile:1

# The base is pinned to an exact node minor on purpose: node:sqlite is experimental and can change between minors.
# Bump it by hand (Dependabot proposes it) and let the upgrade workflow run before merging.
# ── build: install, bundle (the release workflow runs the tests before it builds) ─
# The build stage runs on the builder's own platform: its output is plain JS and static files, and an arm64 install under
# QEMU crashed and hung the 0.7.0 and 0.8.0 release builds.
FROM --platform=$BUILDPLATFORM node:24.22-alpine3.24 AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY . .
# .npmrc pins the node of the host scripts (use-node-version). The base here is the minor only (a patch newer than the pin),
# and pnpm would fetch the pinned patch, which it cannot do on musl (ERR_PNPM_MUSL): the image builds with its own node.
RUN rm -f .npmrc
# a checkout made under umask 077 has owner-only files, and the app runs as node, not root
# PRIVATE_BUILD=true builds the owner's private modules in (update.sh passes it on the source channel when .env has
# TALOUS_PRIVATE_BUILD=yes). The published tree has no build:private script, so there the build stops with a message
# instead of making the public image under that name. The private migrations land in dist/private-migrations; the
# public build leaves that folder empty, which the runtime stage copies either way.
ARG PRIVATE_BUILD=false
RUN if [ "$PRIVATE_BUILD" = true ]; then \
      grep '"build:private"' package.json >/dev/null || { echo "PRIVATE_BUILD=true needs the private repository; this tree has no build:private script. Remove TALOUS_PRIVATE_BUILD from .env." >&2; exit 1; }; \
      pnpm build:private || exit 1; \
      ls apps/server/dist/private-migrations/*.sql >/dev/null || { echo "The private build made no dist/private-migrations." >&2; exit 1; }; \
    elif [ "$PRIVATE_BUILD" = false ]; then pnpm build && mkdir -p apps/server/dist/private-migrations; \
    else echo "PRIVATE_BUILD is true or false, not $PRIVATE_BUILD." >&2; exit 1; fi \
 && chmod -R a+rX apps/server/dist apps/server/migrations apps/web/dist

# ── runtime: one bundled JS file + static UI, no node_modules ─
FROM node:24.22-alpine3.24
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8080 \
    TZ=Europe/Helsinki
# /secrets: the app secret (created by the app on first start), owner-only
RUN mkdir /data /secrets && chown node:node /data /secrets && chmod 700 /secrets
# ssh-keygen checks the signature of an add-on module bundle against module_signers (docs/MODULES.md)
RUN apk add --no-cache openssh-keygen
WORKDIR /app
COPY release/module_signers ./module_signers
COPY --from=build /app/apps/server/dist/node.js ./dist/node.js
# the helper of a Windows install: the release workflow takes it and the rest of /app from the tested image for the Windows files
COPY --from=build /app/apps/server/dist/win-helper.js ./dist/win-helper.js
COPY --from=build /app/apps/server/migrations ./migrations
COPY --from=build /app/apps/server/dist/private-migrations ./dist/private-migrations
COPY --from=build /app/apps/web/dist ./public
# the licence and the notices of the packages in the bundle travel with it
COPY --from=build /app/LICENSE /app/THIRD_PARTY_NOTICES ./
# talous.commit: scripts/update.sh and doctor.sh compare it with the checkout.
# talous.compose: the docker-compose.yml layout this image expects (x-talous-compat in docker-compose.yml).
# An update that needs a newer layout refuses to start the image on an older compose file.
ARG GIT_COMMIT=unknown
ARG APP_VERSION=unknown
ARG COMPOSE_COMPAT=1
ARG PRIVATE_BUILD=false
LABEL talous.commit=$GIT_COMMIT \
      talous.version=$APP_VERSION \
      talous.compose=$COMPOSE_COMPAT \
      talous.private=$PRIVATE_BUILD \
      org.opencontainers.image.title="Omatalous" \
      org.opencontainers.image.source="https://github.com/jouni-mikkola/omatalous" \
      org.opencontainers.image.version=$APP_VERSION \
      org.opencontainers.image.revision=$GIT_COMMIT \
      org.opencontainers.image.licenses="AGPL-3.0-only"
USER node
VOLUME ["/data", "/secrets"]
EXPOSE 8080
# start-period: a big database is opened, migrated and checked before the first answer
HEALTHCHECK --interval=60s --timeout=5s --start-period=120s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/node.js"]
