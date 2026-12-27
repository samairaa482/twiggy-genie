# ---- Stage 1: Build Frontend (React + Vite) ----
FROM node:22-alpine AS web-builder
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---- Stage 2: Build Backend (Express + MCP Server) ----
FROM node:22-alpine AS server-builder
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build

# ---- Stage 3: Minimal Production Runtime ----
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
COPY server/package*.json ./server/
WORKDIR /app/server
RUN npm ci --omit=dev

WORKDIR /app
COPY --from=server-builder /app/server/dist ./server/dist
COPY --from=web-builder /app/web/dist ./web/dist
COPY data/raw/twiggy_genie_v1 ./data/raw/twiggy_genie_v1
COPY evals ./evals

EXPOSE 3000
CMD ["node", "server/dist/index.js"]
