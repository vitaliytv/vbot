FROM oven/bun:1-alpine

RUN apk add --no-cache ffmpeg

WORKDIR /app

COPY package.json bun.lockb* ./
COPY apps/bot/package.json ./apps/bot/package.json
RUN bun install --frozen-lockfile --production

COPY apps/bot ./apps/bot

ENV NODE_ENV=production
WORKDIR /app/apps/bot
CMD ["bun", "run", "index.js"]
