#!/usr/bin/env bash
# Gera mosquitto/config/passwd (usuario/senha do broker) usando um container descartavel.
# Uso: bash scripts/gerar-senha-mqtt.sh (o Mosquitto solicita a senha sem ecoar o texto)
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USUARIO="${MQTT_USER:-fazenda}"

docker run --rm -it \
  -v "$RAIZ/mosquitto/config:/mosquitto/config" \
  eclipse-mosquitto:2 \
  mosquitto_passwd -c /mosquitto/config/passwd "$USUARIO"

echo "OK: $RAIZ/mosquitto/config/passwd gerado."
echo "Coloque a mesma senha em MQTT_PASS no .env e VITE_MQTT_PASS em farm3d/.env"
