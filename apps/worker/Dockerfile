# Build from monorepo root: docker build -f apps/worker/Dockerfile -t retro-worker .
FROM node:22-slim AS base

# Install FFmpeg and CA certificates
RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy workspace manifests
COPY package.json package-lock.json* ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/worker/package.json ./apps/worker/

# Install dependencies for shared and worker
RUN npm install --workspace=packages/shared --workspace=apps/worker

# Copy source files
COPY packages/shared ./packages/shared
COPY apps/worker ./apps/worker

# Build shared package then worker and verify runtime Firestore import
RUN npm run build --workspace=packages/shared && \
    npm run build --workspace=apps/worker && \
    node -e "require('firebase-admin/firestore'); console.log('firestore-ok')"

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "apps/worker/dist/index.js"]
