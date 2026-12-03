FROM node:22-alpine AS builder
WORKDIR /src
COPY ark-proto/package.json ark-proto/package-lock.json ./ark-proto/
RUN cd /src/ark-proto && npm ci
COPY ark-proto/gen/ts ./ark-proto/gen/ts
COPY ark-web-console/package.json ark-web-console/package-lock.json ./ark-web-console/
WORKDIR /src/ark-web-console
RUN npm ci
COPY ark-web-console/ ./
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=builder /src/ark-web-console/dist /usr/share/nginx/html
COPY ark-web-console/nginx/default.conf.template /etc/nginx/templates/default.conf.template
ENV ARK_CONTROL_PLANE_UPSTREAM=http://ark-control-plane.ark-system.svc.cluster.local:8080
EXPOSE 80
