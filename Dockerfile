FROM node:24-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS base
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN corepack enable && corepack install

FROM base AS build
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline && pnpm build

FROM build AS prod-deps
RUN pnpm deploy --prod /prod

FROM node:24-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS runtime
ENV NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NO_UPDATE_NOTIFIER=1
WORKDIR /app
COPY --from=prod-deps /prod/package.json ./package.json
COPY --from=prod-deps /prod/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
COPY authz ./authz
COPY registry.json ./registry.json
USER 1000:1000
EXPOSE 3000
CMD ["node", "dist/main.js"]
