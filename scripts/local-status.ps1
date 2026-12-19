# Windows PowerShell wrapper for ./scripts/local-status.sh via WSL2
$ErrorActionPreference = 'Stop'
$rootWin = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$rootWsl = (& wsl.exe wslpath -u ($rootWin -replace '\\', '/')).Trim()

& wsl.exe -e bash -lc "cd '$rootWsl' && ./scripts/local-status.sh"
exit $LASTEXITCODE

