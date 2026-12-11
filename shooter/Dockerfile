# Dev + build image for the shooter app. Everything (node, pnpm, deps) lives in the container.
FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

# Dev server (used by docker compose)
FROM base AS dev
EXPOSE 4200
CMD ["pnpm", "exec", "ng", "serve", "--host", "0.0.0.0", "--port", "4200", "--poll", "1000"]

# Production build
FROM base AS build
RUN pnpm build

# Static serve of the production build
FROM nginx:alpine AS prod
COPY --from=build /app/dist/shooter/browser /usr/share/nginx/html
EXPOSE 80
