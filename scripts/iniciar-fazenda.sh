#!/usr/bin/env bash
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$RAIZ/.run"

for comando in docker node npm; do
  command -v "$comando" >/dev/null 2>&1 || { echo "Comando '$comando' nao encontrado." >&2; exit 1; }
done

if [[ ! -f "$RAIZ/.env" ]]; then
  cp "$RAIZ/.env.example" "$RAIZ/.env"
  echo "Criei .env. Preencha as credenciais e execute o script novamente."
  exit 1
fi
if [[ ! -f "$RAIZ/mosquitto/config/passwd" ]]; then
  echo "Gere mosquitto/config/passwd com scripts/gerar-senha-mqtt.sh e use a mesma senha em MQTT_PASS no .env." >&2
  exit 1
fi
if [[ ! -f "$RAIZ/farm3d/.env" ]]; then
  cp "$RAIZ/farm3d/.env.example" "$RAIZ/farm3d/.env"
  echo "Criei farm3d/.env. Confirme que VITE_MQTT_USER e VITE_MQTT_PASS correspondem ao broker."
fi
if [[ ! -f "$RAIZ/homeassistant/secrets.yaml" ]]; then
  cp "$RAIZ/homeassistant/secrets.example.yaml" "$RAIZ/homeassistant/secrets.yaml"
  echo "Criei homeassistant/secrets.yaml. Ajuste whatsapp_alert_number antes de usar notificacoes."
fi

for servico in sensor-sim agent whatsapp-bot farm3d; do
  echo "Instalando dependencias: $servico"
  (cd "$RAIZ/$servico" && npm ci)
done

(cd "$RAIZ" && docker compose up -d)
mkdir -p "$RUN_DIR"

iniciar_node() {
  local nome="$1" pasta="$2" arquivo="$3"
  shift 3
  (
    cd "$RAIZ/$pasta"
    nohup node "$arquivo" "$@" >"$RUN_DIR/$nome.log" 2>&1 </dev/null &
    echo $! >"$RUN_DIR/$nome.pid"
  )
  echo "Iniciado: $nome (logs em .run/$nome.log)"
}

iniciar_node sensor-sim sensor-sim src/index.js
iniciar_node agent agent src/index.js
iniciar_node whatsapp-bot whatsapp-bot src/index.js
iniciar_node farm3d farm3d node_modules/vite/bin/vite.js --host 127.0.0.1

echo
echo "Home Assistant: http://localhost:8123"
echo "Fazenda 3D:     http://localhost:5173"
echo "Logs:           .run/*.log"
echo "Encerrar:       bash scripts/parar-fazenda.sh"
