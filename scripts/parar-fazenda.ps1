$ErrorActionPreference = 'Continue'
$raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$runDir = Join-Path $raiz '.run'

if (Test-Path $runDir) {
  Get-ChildItem -Path $runDir -Filter '*.pid' | ForEach-Object {
    $id = [int](Get-Content $_.FullName -Raw)
    & taskkill.exe /PID $id /T /F 2>$null | Out-Null
    Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
    Write-Host "Encerrado: $($_.BaseName)"
  }
}

Push-Location $raiz
try { & docker compose stop } finally { Pop-Location }
