FROM node:20-alpine

RUN apk add --no-cache ffmpeg

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=optional

COPY . .

ENV NODE_ENV=production
CMD ["node", "index.js"]
