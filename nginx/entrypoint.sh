#!/bin/sh
set -eu

if [ -s /etc/ark/tls/tls.crt ] && [ -s /etc/ark/tls/tls.key ]; then
  TLS_CERT_PATH="/etc/ark/tls/tls.crt"
  TLS_KEY_PATH="/etc/ark/tls/tls.key"
else
  mkdir -p /tmp/ark-tls
  TLS_CERT_PATH="/tmp/ark-tls/tls.crt"
  TLS_KEY_PATH="/tmp/ark-tls/tls.key"
  if [ ! -s "$TLS_CERT_PATH" ] || [ ! -s "$TLS_KEY_PATH" ]; then
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 \
      -nodes -days 3650 \
      -keyout "$TLS_KEY_PATH" \
      -out "$TLS_CERT_PATH" \
      -subj "/CN=ark-web-console" \
      -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
    chmod 600 "$TLS_KEY_PATH"
  fi
fi

: "${ARK_CONTROL_PLANE_UPSTREAM:=https://ark-control-plane.ark-system.svc.cluster.local:8443}"
export TLS_CERT_PATH TLS_KEY_PATH ARK_CONTROL_PLANE_UPSTREAM

mkdir -p /etc/nginx/conf.d
envsubst '${TLS_CERT_PATH} ${TLS_KEY_PATH} ${ARK_CONTROL_PLANE_UPSTREAM}' \
  < /etc/nginx/templates/default.conf.template \
  > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'
