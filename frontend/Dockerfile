FROM docker.io/node:alpine

RUN apk add --no-cache curl

WORKDIR /app

RUN npm install -g corepack \
  && corepack enable \
  && corepack prepare pnpm@9 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --no-frozen-lockfile

COPY --parents public/ src/ components.json next.config.ts \
  postcss.config.mjs tsconfig.json ./

# NEXT_PUBLIC_* values are inlined by Next.js at build time, so they must be
# present as build args and exported as ENV before `pnpm build` runs.
ARG NEXT_PUBLIC_BACKEND_PATH
ARG NEXT_PUBLIC_STRATUSD_PORT
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID

ENV NEXT_PUBLIC_BACKEND_PATH=${NEXT_PUBLIC_BACKEND_PATH} \
    NEXT_PUBLIC_STRATUSD_PORT=${NEXT_PUBLIC_STRATUSD_PORT} \
    NEXT_PUBLIC_GOOGLE_CLIENT_ID=${NEXT_PUBLIC_GOOGLE_CLIENT_ID}

RUN pnpm build

CMD ["pnpm", "start"]