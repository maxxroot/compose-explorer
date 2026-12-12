FROM node:24-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build -- --base /

FROM nginx/nginx-unprivileged:stable-alpine
COPY --from=build /app/dist/ /usr/share/nginx/html/

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/"]

EXPOSE 8080
