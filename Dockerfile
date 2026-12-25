# Runs the unit tests and bundles the app. The desktop overlay itself cannot run in a container.
#   docker build -t reminder-buddy .
#   docker build --output type=local,dest=dist .    (copy the bundle out)

FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts skips the Electron download, which tests and bundling do not need
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM deps AS build
COPY . .
RUN npm test && node scripts/build.mjs --minify

FROM scratch AS bundle
COPY --from=build /app/dist /
