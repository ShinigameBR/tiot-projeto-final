# Gera mosquitto/config/passwd (usuario/senha do broker) usando um container descartavel.
# Uso:
#   ./scripts/gerar-senha-mqtt.ps1
param(
  [string]$Usuario = "fazenda",
  [string]$Senha
)

$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$destino = Join-Path $raiz "mosquitto/config/passwd"

if (-not $Senha) {
  $Senha = Read-Host "Senha do usuario '$Usuario'"
}
if (-not $Senha) {
  throw "Senha vazia. Abortando."
}

docker run --rm `
  -v "${raiz}/mosquitto/config:/mosquitto/config" `
  eclipse-mosquitto:2 `
  mosquitto_passwd -c -b /mosquitto/config/passwd $Usuario $Senha

if (Test-Path $destino) {
  Write-Host "OK: $destino gerado. Lembre-se de colocar a mesma senha em MQTT_PASS no .env" -ForegroundColor Green
} else {
  throw "Nao foi possivel gerar $destino"
}
