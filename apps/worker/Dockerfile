FROM node:26-alpine
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/card-template/package.json packages/card-template/package.json
RUN npm ci --workspace @kode/worker --workspace @kode/api --workspace @kode/shared --workspace @kode/card-template --include-workspace-root
COPY packages/card-template packages/card-template
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/worker apps/worker
COPY apps/worker/src/worker.ts apps/worker/src/worker.ts
ENV DATABASE_URL=postgresql://kode:build-placeholder@postgres:5432/kode_cards?schema=public
RUN npm run db:generate -w @kode/api && npm run build -w @kode/card-template && npm run build -w @kode/shared && npm run build -w @kode/api && npm run build -w @kode/worker && test -s apps/worker/dist/worker.js
WORKDIR /app/apps/worker
CMD ["npm", "run", "start"]
