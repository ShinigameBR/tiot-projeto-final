#!/usr/bin/env bash
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$RAIZ/.run"

for comando in docker node npm; do
  command -v "$comando" >/dev/null 2>&1 || { echo "Comando '$comando' nao encontrado." >&2; exit 1; }
done

whatsapp_autenticado() {
  local base="$RAIZ/.wwebjs_auth"
  [[ -d "$base" ]] || return 1
  # LocalAuth grava sessao em session*/ ou Default/
  find "$base" -mindepth 1 -maxdepth 2 -type d \( -name 'session*' -o -name 'Default' \) | grep -q .
}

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

mkdir -p "$RUN_DIR"

# --- Verificacao de login do WhatsApp (obrigatoria antes de subir os demais) ---
if ! whatsapp_autenticado; then
  echo
  echo "WhatsApp nao esta logado (sessao local nao encontrada em .wwebjs_auth/)."
  echo "Vou iniciar a ponte WhatsApp para voce escanear o QR Code. Apos o login, os demais servicos serao iniciados."
  echo "Pressione Ctrl+C para cancelar."
  echo
  BOT_LOG="$RUN_DIR/whatsapp-bot-login.log"
  : > "$BOT_LOG"
  (
    cd "$RAIZ/whatsapp-bot"
    node src/index.js >"$BOT_LOG" 2>&1 &
    echo $! >"$RUN_DIR/whatsapp-login.pid"
  )
  BOT_PID="$(cat "$RUN_DIR/whatsapp-login.pid")"
  echo "Ponte WhatsApp iniciada para login (PID $BOT_PID). Aguardando autenticacao..."
  echo "Logs: $BOT_LOG"
  tail -n 0 -f "$BOT_LOG" &
  TAIL_PID=$!
  autenticado=0
  inicio=$(date +%s)
  timeout=300
  while [[ $autenticado -eq 0 ]]; do
    sleep 2
    if ! kill -0 "$BOT_PID" 2>/dev/null; then
      kill "$TAIL_PID" 2>/dev/null || true
      echo "O processo do WhatsApp encerrou antes de autenticar. Veja $BOT_LOG" >&2
      exit 1
    fi
    if grep -Eq "pronto para enviar e receber mensagens|autenticado" "$BOT_LOG"; then
      autenticado=1
    fi
    agora=$(date +%s)
    if [[ $autenticado -eq 0 && $((agora - inicio)) -gt $timeout ]]; then
      kill "$TAIL_PID" 2>/dev/null || true
      kill "$BOT_PID" 2>/dev/null || true
      echo "Timeout: WhatsApp nao autenticou em 5 minutos. Execute novamente." >&2
      exit 1
    fi
  done
  kill "$TAIL_PID" 2>/dev/null || true
  echo
  echo "WhatsApp autenticado com sucesso. Encerrando instancia temporaria de login..."
  kill "$BOT_PID" 2>/dev/null || true
  sleep 2
else
  echo "Sessao do WhatsApp encontrada (.wwebjs_auth). Login nao necessario."
fi

(cd "$RAIZ" && docker compose up -d)

iniciar_node() {
  local nome="$1" pasta="$2" arquivo="$3"
  shift 3
  (
    cd "$RAIZ/$pasta"
    nohup node "$arquivo" "$@" >"$RUN_DIR/$nome.log" 2>&1 </dev/null &
    echo $! >"$RUN_DIR/$nome.pid"
  )
  echo "Iniciado: $nome (PID $(cat "$RUN_DIR/$nome.pid"))"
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
echo
echo "Mostrando logs em tempo real (Ctrl+C para sair; os servicos continuam rodando):"
echo "--------------------------------------------------------------------------------"
touch "$RUN_DIR"/sensor-sim.log "$RUN_DIR"/agent.log "$RUN_DIR"/whatsapp-bot.log "$RUN_DIR"/farm3d.log
tail -n 10 -f "$RUN_DIR"/sensor-sim.log "$RUN_DIR"/agent.log "$RUN_DIR"/whatsapp-bot.log "$RUN_DIR"/farm3d.log
