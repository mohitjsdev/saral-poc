# Windows PowerShell wrapper for ./scripts/local-down.sh via WSL2
param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs
)

$ErrorActionPreference = 'Stop'
$rootWin = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$rootWsl = (& wsl.exe wslpath -u ($rootWin -replace '\\', '/')).Trim()
$quotedArgs = ($ExtraArgs | ForEach-Object { "'" + ($_ -replace "'", "'\"'\"'") + "'" }) -join ' '

& wsl.exe -e bash -lc "cd '$rootWsl' && ./scripts/local-down.sh $quotedArgs"
exit $LASTEXITCODE

