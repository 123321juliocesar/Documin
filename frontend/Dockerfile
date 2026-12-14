FROM node:24-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG PUBLIC_API_URL=/api
ARG PUBLIC_SITE_URL=http://localhost:3002
ENV PUBLIC_API_URL=${PUBLIC_API_URL}
ENV PUBLIC_SITE_URL=${PUBLIC_SITE_URL}
RUN npm run build

FROM nginx:stable-alpine AS runtime

ENV API_UPSTREAM=documin.railway.internal:3000
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/ /usr/share/nginx/html/
EXPOSE 3002
