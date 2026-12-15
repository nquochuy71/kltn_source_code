# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS build
COPY package.json package-lock.json ./
COPY scripts/install-hooks.js ./scripts/install-hooks.js
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN --mount=type=cache,target=/root/.npm npm ci && ./node_modules/.bin/prisma generate
COPY . .
ARG NEXT_PUBLIC_MAX_FILE_SIZE_MB=10
ARG NEXT_PUBLIC_MAX_FILES_PER_UPLOAD=5
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY=
ENV NEXT_TELEMETRY_DISABLED=1
RUN DATABASE_URL='postgresql://build:build@127.0.0.1:5432/build?schema=public' \
    AUTH_SECRET='build-only-placeholder-not-used-at-runtime' npm run build \
    && rm -rf .next/cache

FROM base AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer fonts-dejavu-core tzdata \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app /app
RUN install -d -o node -g node /app/storage
ARG NEXT_PUBLIC_MAX_FILE_SIZE_MB=10
ARG NEXT_PUBLIC_MAX_FILES_PER_UPLOAD=5
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY=
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 SOFFICE_PATH=/usr/bin/soffice \
    NEXT_PUBLIC_MAX_FILE_SIZE_MB=$NEXT_PUBLIC_MAX_FILE_SIZE_MB \
    NEXT_PUBLIC_MAX_FILES_PER_UPLOAD=$NEXT_PUBLIC_MAX_FILES_PER_UPLOAD \
    NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY
USER node
EXPOSE 3000
CMD ["npm", "start", "--", "--hostname", "0.0.0.0"]
