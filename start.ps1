$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Instale Node.js 22+ e reabra o terminal.' }
node scripts/launch.mjs
exit $LASTEXITCODE
