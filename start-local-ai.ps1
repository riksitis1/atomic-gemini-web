$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ModelPath = Join-Path $Root 'models\Huihui-Qwen3.6-35B-A3B-Claude-4.7-Opus-abliterated.i1-IQ4_XS.gguf'
$LocalServer = Join-Path $Root 'runtime\llama-server.exe'
$FallbackServer = 'C:\Users\Riko\AppData\Roaming\Atomic Chat\data\llamacpp-upstream\backends\b13043\win-cuda-13.5-x64\build\bin\llama-server.exe'

$ServerExe = if (Test-Path $LocalServer) { $LocalServer } elseif (Test-Path $FallbackServer) { $FallbackServer } else {
  Write-Error "llama-server.exe not found in runtime\ or Atomic Chat backends."
  exit 1
}

if (-not (Test-Path $ModelPath)) {
  Write-Error "Model file not found at: $ModelPath"
  exit 1
}

$PortInUse = Get-NetTCPConnection -LocalPort 1337 -State Listen -ErrorAction SilentlyContinue
if ($PortInUse) {
  Write-Host "[!] Port 1337 is already in use (probably Atomic Chat). Close Atomic Chat first and re-run." -ForegroundColor Yellow
  exit 1
}

Write-Host "[*] Starting Cloudflare Tunnel -> http://127.0.0.1:1337 in a new window..." -ForegroundColor Cyan
Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit", "-Command", "cloudflared tunnel --url http://127.0.0.1:1337"

Write-Host "[*] Starting Qwen3.6 35B-A3B (Claude 4.7 Opus abliterated IQ4_XS) on http://127.0.0.1:1337/v1 ..." -ForegroundColor Green
& $ServerExe `
  -m $ModelPath `
  -a "huihui-qwen3.6-35b-a3b-claude-4.7-opus" `
  --host "127.0.0.1" `
  --port 1337 `
  --ctx-size 16384 `
  --parallel 1 `
  --fit on `
  --flash-attn auto `
  --sleep-idle-seconds 300 `
  --poll 0 `
  --prio -1 `
  --no-webui `
  --jinja
