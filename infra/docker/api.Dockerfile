# syntax=docker/dockerfile:1
FROM node:22-alpine AS application

# BuildKit's optional secret extends Node's CA trust in a managed environment.
# It is never copied into an image layer. Ordinary local builds need no secret.
RUN --mount=type=bind,target=/src,readonly \
    --mount=type=secret,id=proxy_ca \
    set -eu; \
    if [ -f /run/secrets/proxy_ca ]; then \
      export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; \
      cat /etc/ssl/certs/ca-certificates.crt /run/secrets/proxy_ca > /tmp/livestar-build-ca.pem; \
      export SSL_CERT_FILE=/tmp/livestar-build-ca.pem; \
    fi; \
    mkdir -p /app/apps/api /app/apps/web /app/packages/database /app/packages/money; \
    cp /src/package.json /src/package-lock.json /src/tsconfig.base.json /app/; \
    cp /src/apps/api/package.json /src/apps/api/tsconfig.json /src/apps/api/tsconfig.build.json /app/apps/api/; \
    cp /src/apps/web/package.json /app/apps/web/; \
    cp -R /src/apps/api/src /app/apps/api/src; \
    cp /src/packages/database/package.json /src/packages/database/tsconfig.json /app/packages/database/; \
    cp -R /src/packages/database/src /src/packages/database/prisma /app/packages/database/; \
    cp /src/packages/money/package.json /src/packages/money/tsconfig.json /app/packages/money/; \
    cp -R /src/packages/money/src /app/packages/money/; \
    cd /app \
    && apk add --no-cache openssl \
    && npm ci --strict-ssl=true --workspace=@livestar/api --workspace=@livestar/database --workspace=@livestar/money --include-workspace-root \
    && DATABASE_URL=postgresql://build:build@localhost:5432/build \
       DATABASE_MIGRATION_URL=postgresql://build:build@localhost:5432/build \
       npm run db:generate \
    && npm run build --workspace=@livestar/database \
    && npm run build --workspace=@livestar/money \
    && npm run build --workspace=@livestar/api \
    && npm prune --omit=dev --workspace=@livestar/api --workspace=@livestar/database --workspace=@livestar/money --include-workspace-root \
    && npm cache clean --force \
    && rm -f /tmp/livestar-build-ca.pem \
    && chown -R node:node /app

ENV NODE_ENV=production PORT=4000
USER node
EXPOSE 4000
CMD ["node", "/app/apps/api/dist/main.js"]
