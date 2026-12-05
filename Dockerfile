# Image produksi API Pyt. Dibangun oleh scripts/deploy.sh di pyt-server.
# Konteks build berisi isi repo backend ditambah data/spec, data/generated, dan data/kamus dari repo pyt-android.
FROM node:22-bookworm-slim AS dependensi
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    DATA_DIR=/app/data
WORKDIR /app
COPY --from=dependensi /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY migrations ./migrations
COPY data ./data
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
