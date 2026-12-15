FROM node:26-alpine AS build
WORKDIR /app
ARG VITE_BASE_PATH=/
ENV VITE_BASE_PATH=${VITE_BASE_PATH}
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/card-template/package.json packages/card-template/package.json
RUN npm ci --workspace @kode/web --workspace @kode/shared --workspace @kode/card-template --include-workspace-root
COPY packages/card-template packages/card-template
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @kode/card-template && npm run build -w @kode/shared && npm run build -w @kode/web
FROM nginx:1.27-alpine
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
