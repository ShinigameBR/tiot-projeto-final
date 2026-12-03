#!/usr/bin/env bash
# Gera mosquitto/config/passwd (usuario/senha do broker) usando um container descartavel.
# Uso:
#   MQTT_PASS=minhasenha bash scripts/gerar-senha-mqtt.sh
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USUARIO="${MQTT_USER:-fazenda}"
SENHA="${MQTT_PASS:-}"

if [ -z "$SENHA" ]; then
  read -r -s -p "Senha do usuario '$USUARIO': " SENHA
  echo
fi

docker run --rm \
  -v "$RAIZ/mosquitto/config:/mosquitto/config" \
  eclipse-mosquitto:2 \
  mosquitto_passwd -c -b /mosquitto/config/passwd "$USUARIO" "$SENHA"

echo "OK: $RAIZ/mosquitto/config/passwd gerado."
echo "Coloque a mesma senha em MQTT_PASS no .env"
