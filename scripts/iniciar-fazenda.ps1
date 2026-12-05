param([switch]$PularInstalacao)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Exigir-Comando([string]$Nome) {
  if (-not (Get-Command $Nome -ErrorAction SilentlyContinue)) {
    throw "Comando '$Nome' nao encontrado. Instale a dependencia e tente novamente."
  }
}

Exigir-Comando 'docker'
Exigir-Comando 'node'
Exigir-Comando 'npm'

$envRaiz = Join-Path $raiz '.env'
if (-not (Test-Path $envRaiz)) {
  Copy-Item (Join-Path $raiz '.env.example') $envRaiz
  throw 'Criei .env a partir de .env.example. Preencha as credenciais e execute o script novamente.'
}

$senhaMosquitto = Join-Path $raiz 'mosquitto/config/passwd'
if (-not (Test-Path $senhaMosquitto)) {
  throw "Arquivo mosquitto/config/passwd ausente. Gere-o com .\scripts\gerar-senha-mqtt.ps1 e use a mesma senha em MQTT_PASS no .env."
}

$farmEnv = Join-Path $raiz 'farm3d/.env'
if (-not (Test-Path $farmEnv)) {
  Copy-Item (Join-Path $raiz 'farm3d/.env.example') $farmEnv
  Write-Host 'Criei farm3d/.env. Confirme que VITE_MQTT_USER e VITE_MQTT_PASS correspondem ao broker.' -ForegroundColor Yellow
}

$haSecrets = Join-Path $raiz 'homeassistant/secrets.yaml'
if (-not (Test-Path $haSecrets)) {
  Copy-Item (Join-Path $raiz 'homeassistant/secrets.example.yaml') $haSecrets
  Write-Host 'Criei homeassistant/secrets.yaml. Ajuste whatsapp_alert_number antes de usar notificacoes.' -ForegroundColor Yellow
}

$servicos = @(
  @{ Nome = 'Simulador de sensores'; Pasta = 'sensor-sim'; Arquivo = 'src/index.js' },
  @{ Nome = 'Agente LLM'; Pasta = 'agent'; Arquivo = 'src/index.js' },
  @{ Nome = 'Ponte WhatsApp'; Pasta = 'whatsapp-bot'; Arquivo = 'src/index.js' },
  @{ Nome = 'Fazenda 3D'; Pasta = 'farm3d'; Arquivo = 'node_modules/vite/bin/vite.js' }
)

if (-not $PularInstalacao) {
  foreach ($servico in $servicos) {
    $pastaServico = Join-Path $raiz $servico.Pasta
    Write-Host "Instalando dependencias: $($servico.Pasta)"
    Push-Location $pastaServico
    try { & npm.cmd ci } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw "Falha no npm ci em $($servico.Pasta)." }
  }
}

Push-Location $raiz
try { & docker compose up -d } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { throw 'Falha ao iniciar Mosquitto/Home Assistant com Docker Compose.' }

$runDir = Join-Path $raiz '.run'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null
foreach ($servico in $servicos) {
  $pastaServico = Join-Path $raiz $servico.Pasta
  if ($servico.Pasta -eq 'farm3d') {
    $argumentos = @($servico.Arquivo, '--host', '127.0.0.1')
  } else {
    $argumentos = @($servico.Arquivo)
  }
  $logBase = Join-Path $runDir $servico.Pasta
  $processo = Start-Process -FilePath 'node.exe' `
    -ArgumentList $argumentos `
    -WorkingDirectory $pastaServico `
    -RedirectStandardOutput "$logBase.log" `
    -RedirectStandardError "$logBase.error.log" `
    -WindowStyle Hidden `
    -PassThru
  Set-Content -Path (Join-Path $runDir "$($servico.Pasta).pid") -Value $processo.Id
  Write-Host "Iniciado: $($servico.Nome) (PID $($processo.Id), logs em .run/$($servico.Pasta).log)" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Servicos iniciados:' -ForegroundColor Green
Write-Host '  Home Assistant: http://localhost:8123'
Write-Host '  Fazenda 3D:     http://localhost:5173'
Write-Host '  Logs:            .run/*.log e .run/*.error.log'
Write-Host '  Encerrar:        .\scripts\parar-fazenda.ps1'
