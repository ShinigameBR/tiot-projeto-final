param([switch]$PularInstalacao)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Exigir-Comando([string]$Nome) {
  if (-not (Get-Command $Nome -ErrorAction SilentlyContinue)) {
    throw "Comando '$Nome' nao encontrado. Instale a dependencia e tente novamente."
  }
}

function Testar-WhatsAppAutenticado {
  $base = Join-Path $raiz '.wwebjs_auth'
  if (-not (Test-Path $base)) { return $false }
  # LocalAuth cria session-<clientId> (padrao: session) ou pastas Default/ com dados.
  $marcadores = @(
    (Join-Path $base 'session'),
    (Join-Path $base 'session-default')
  )
  foreach ($m in $marcadores) {
    if (Test-Path $m) { return $true }
  }
  $temSessao = Get-ChildItem -Path $base -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'session*' -or $_.Name -eq 'Default' } |
    Select-Object -First 1
  return [bool]$temSessao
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

$runDir = Join-Path $raiz '.run'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null

# --- Verificacao de login do WhatsApp (obrigatoria antes de subir os demais) ---
if (-not (Testar-WhatsAppAutenticado)) {
  Write-Host ''
  Write-Host 'WhatsApp nao esta logado (sessao local nao encontrada em .wwebjs_auth/).' -ForegroundColor Yellow
  Write-Host 'Vou iniciar a ponte WhatsApp para voce escanear o QR Code. Apos o login, os demais servicos serao iniciados.' -ForegroundColor Yellow
  Write-Host 'Pressione Ctrl+C para cancelar.' -ForegroundColor DarkGray
  Write-Host ''

  $botDir = Join-Path $raiz 'whatsapp-bot'
  $botLog = Join-Path $runDir 'whatsapp-bot-login.log'
  $botErr = Join-Path $runDir 'whatsapp-bot-login.error.log'
  if (Test-Path $botLog) { Remove-Item $botLog -Force }
  if (Test-Path $botErr) { Remove-Item $botErr -Force }
  New-Item -ItemType File -Force -Path $botLog | Out-Null
  New-Item -ItemType File -Force -Path $botErr | Out-Null

  $botProc = Start-Process -FilePath 'node.exe' `
    -ArgumentList @('src/index.js') `
    -WorkingDirectory $botDir `
    -RedirectStandardOutput $botLog `
    -RedirectStandardError $botErr `
    -WindowStyle Hidden `
    -PassThru

  Write-Host "Ponte WhatsApp iniciada para login (PID $($botProc.Id)). Aguardando autenticacao..." -ForegroundColor Cyan
  Write-Host "Logs: $botLog" -ForegroundColor DarkGray

  $autenticado = $false
  $inicio = Get-Date
  $timeoutMin = 5
  $ultimoTamanho = 0
  while (-not $autenticado) {
    Start-Sleep -Seconds 2
    if ($botProc.HasExited) {
      Write-Host 'O processo do WhatsApp encerrou antes de autenticar. Veja os logs:' -ForegroundColor Red
      if (Test-Path $botLog) { Get-Content $botLog -Tail 80 }
      if (Test-Path $botErr) { Get-Content $botErr -Tail 40 }
      throw 'Falha no login do WhatsApp.'
    }

    # Mostra linhas novas do log (onde o QR aparece)
    if (Test-Path $botLog) {
      $conteudo = Get-Content $botLog -Raw -ErrorAction SilentlyContinue
      if ($conteudo -and $conteudo.Length -gt $ultimoTamanho) {
        $novo = $conteudo.Substring($ultimoTamanho)
        Write-Host $novo -NoNewline
        $ultimoTamanho = $conteudo.Length
      }
      if ($conteudo -match 'pronto para enviar e receber mensagens|sessao autenticada|conectado ao broker') {
        # "conectado ao broker" aparece antes do ready; ready/autenticado confirma login
      }
      if ($conteudo -match 'pronto para enviar e receber mensagens|autenticado') {
        $autenticado = $true
      }
    }

    if (-not $autenticado -and ((Get-Date) - $inicio).TotalMinutes -gt $timeoutMin) {
      Stop-Process -Id $botProc.Id -Force -ErrorAction SilentlyContinue
      throw "Timeout: WhatsApp nao autenticou em $timeoutMin minutos. Execute o script novamente para tentar de novo."
    }
  }

  Write-Host ''
  Write-Host 'WhatsApp autenticado com sucesso. Encerrando instancia temporaria de login...' -ForegroundColor Green
  Stop-Process -Id $botProc.Id -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
} else {
  Write-Host 'Sessao do WhatsApp encontrada (.wwebjs_auth). Login nao necessario.' -ForegroundColor Green
}

Push-Location $raiz
try { & docker compose up -d } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { throw 'Falha ao iniciar Mosquitto/Home Assistant com Docker Compose.' }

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
  Write-Host "Iniciado: $($servico.Nome) (PID $($processo.Id))" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Servicos iniciados:' -ForegroundColor Green
Write-Host '  Home Assistant: http://localhost:8123'
Write-Host '  Fazenda 3D:     http://localhost:5173'
Write-Host '  Logs:           .run/*.log e .run/*.error.log'
Write-Host '  Encerrar:       .\scripts\parar-fazenda.ps1'
Write-Host ''
Write-Host 'Mostrando logs em tempo real (Ctrl+C para sair; os servicos continuam rodando):' -ForegroundColor Cyan
Write-Host '--------------------------------------------------------------------------------' -ForegroundColor DarkGray

# Mostra logs combinados em tempo real.
$arquivosLog = @(
  (Join-Path $runDir 'sensor-sim.log'),
  (Join-Path $runDir 'agent.log'),
  (Join-Path $runDir 'whatsapp-bot.log'),
  (Join-Path $runDir 'farm3d.log'),
  (Join-Path $runDir 'sensor-sim.error.log'),
  (Join-Path $runDir 'agent.error.log'),
  (Join-Path $runDir 'whatsapp-bot.error.log'),
  (Join-Path $runDir 'farm3d.error.log')
)
foreach ($f in $arquivosLog) { if (-not (Test-Path $f)) { New-Item -ItemType File -Force -Path $f | Out-Null } }
Get-Content -Path $arquivosLog -Wait -Tail 10
