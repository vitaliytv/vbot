FROM mirror.gcr.io/oven/bun:alpine AS build-env

WORKDIR /app

ENV NODE_ENV=production

COPY package.json ./

RUN bun install --production

COPY ./services ./services
COPY ./index.js ./index.js

RUN bun build --compile --outfile app ./index.js

FROM mirror.gcr.io/library/alpine:latest

RUN apk add --no-cache libstdc++ libgcc tzdata ffmpeg

RUN addgroup -g 1000 app && adduser -D -u 1000 -G app app

WORKDIR /app

COPY --from=build-env --chown=app:app /app/app ./app

USER app

CMD ["./app"]
