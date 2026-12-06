# Stage 1: Build PWA frontend
FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts ./
COPY public ./public
COPY src ./src
RUN npm run build:pwa

# Stage 2: Production runtime (Zero external npm dependencies for API server)
FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV STATIC_DIR=/app/dist

COPY --from=builder /app/dist ./dist
COPY cloud-run-api ./cloud-run-api

USER node
EXPOSE 8080

CMD ["node", "cloud-run-api/server.mjs"]
