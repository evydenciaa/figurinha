$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Instale Node.js 22+ e reabra o terminal.' }
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { throw 'Instale FFmpeg (winget install Gyan.FFmpeg) e reabra o terminal.' }
node src/doctor.mjs
if ($LASTEXITCODE -ne 0) { throw 'Diagnóstico falhou.' }
Write-Host 'Abra http://127.0.0.1:8787'
node src/server.mjs
