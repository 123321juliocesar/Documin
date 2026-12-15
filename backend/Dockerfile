FROM node:24-alpine AS dependencies

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:24-alpine AS runtime

RUN apk add --no-cache libreoffice font-dejavu
ENV NODE_ENV=production
WORKDIR /app

COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json server.js app.js ./
COPY --chown=node:node config ./config
COPY --chown=node:node controller ./controller
COPY --chown=node:node middleware ./middleware
COPY --chown=node:node model ./model
COPY --chown=node:node repository ./repository
COPY --chown=node:node routes ./routes
COPY --chown=node:node service ./service
COPY --chown=node:node utils ./utils
COPY --chown=node:node assets ./assets
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node database ./database
RUN mkdir -p /app/data && chown node:node /app/data

USER node
EXPOSE 3000
CMD ["node", "server.js"]
