FROM node:24-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG PUBLIC_API_URL=/api
ARG PUBLIC_SITE_URL=http://localhost:3002
ENV PUBLIC_API_URL=${PUBLIC_API_URL}
ENV PUBLIC_SITE_URL=${PUBLIC_SITE_URL}
ENV NODE_ENV=production
RUN npm run build

FROM nginx:stable-alpine AS runtime

ENV PORT=3002
ENV API_UPSTREAM=https://documin-production.up.railway.app
RUN apk add --no-cache ca-certificates
COPY docker/15-documenta.envsh /docker-entrypoint.d/15-documenta.envsh
RUN sed -i 's/\r$//' /docker-entrypoint.d/15-documenta.envsh && chmod +x /docker-entrypoint.d/15-documenta.envsh
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/ /usr/share/nginx/html/
EXPOSE 3002
