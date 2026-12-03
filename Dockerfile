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
RUN apk add --no-cache openssl \
    && sed -i 's|pid .*;|pid /tmp/nginx.pid;|' /etc/nginx/nginx.conf \
    && sed -i '/^user /d' /etc/nginx/nginx.conf \
    && mkdir -p /tmp/ark-tls /var/cache/nginx /etc/nginx/conf.d /etc/nginx/templates \
    && chown -R 101:101 /tmp/ark-tls /var/cache/nginx /etc/nginx/conf.d \
    && chmod 1777 /tmp
COPY --from=builder /src/ark-web-console/dist /usr/share/nginx/html
COPY ark-web-console/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY ark-web-console/nginx/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENV ARK_CONTROL_PLANE_UPSTREAM=https://ark-control-plane.ark-system.svc.cluster.local:8443
USER 101
EXPOSE 8080 8443
ENTRYPOINT ["/entrypoint.sh"]
