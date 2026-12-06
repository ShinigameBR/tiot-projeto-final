# Gera mosquitto/config/passwd (usuario/senha do broker) usando um container descartavel.
# Uso:
#   ./scripts/gerar-senha-mqtt.ps1
param(
  [string]$Usuario = "fazenda"
)

$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$destino = Join-Path $raiz "mosquitto/config/passwd"

docker run --rm -it `
  -v "${raiz}/mosquitto/config:/mosquitto/config" `
  eclipse-mosquitto:2 `
  mosquitto_passwd -c /mosquitto/config/passwd $Usuario

if (Test-Path $destino) {
  Write-Host "OK: $destino gerado. Coloque a mesma senha em MQTT_PASS no .env e VITE_MQTT_PASS em farm3d/.env" -ForegroundColor Green
} else {
  throw "Nao foi possivel gerar $destino"
}
