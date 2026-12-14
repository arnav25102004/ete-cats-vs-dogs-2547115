FROM node:20-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
FROM node:20-alpine
ARG APP_VERSION=1.0.0
ARG GIT_COMMIT=dev
LABEL org.opencontainers.image.title="cats-vs-dogs" org.opencontainers.image.authors="Arnav Narula 2547115" org.opencontainers.image.version=$APP_VERSION org.opencontainers.image.revision=$GIT_COMMIT
ENV NODE_ENV=production APP_VERSION=$APP_VERSION GIT_COMMIT=$GIT_COMMIT PORT=3000
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js ./
COPY public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node","server.js"]
