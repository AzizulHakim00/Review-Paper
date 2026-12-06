$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function New-DeskPassword {
    $bytes = New-Object byte[] 24
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [Convert]::ToBase64String($bytes).Replace('+','-').Replace('/','_').TrimEnd('=')
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install Docker Desktop and open it before running setup.' }
docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop is not ready. Start it and wait for the engine.' }

New-Item -ItemType Directory -Path 'imports/papers','datasets' -Force | Out-Null
$envFile = Join-Path $PSScriptRoot '.env'
$utf8 = New-Object Text.UTF8Encoding($false)
$current = if ([IO.File]::Exists($envFile)) { [IO.File]::ReadAllText($envFile) } else { '' }
$additions = @()
foreach ($role in @('OWNER','EDITOR','READER')) {
    $key = "WORKSPACE_${role}_PASSWORD"
    if ($current -notmatch "(?m)^\s*$key\s*=") { $additions += "$key=$(New-DeskPassword)" }
}
if ($current -notmatch '(?m)^\s*DESK_PORT\s*=') { $additions += 'DESK_PORT=4173' }
if ($additions.Count -gt 0) {
    $prefix = if ($current.Length -gt 0 -and -not $current.EndsWith("`n")) { [Environment]::NewLine } else { '' }
    [IO.File]::AppendAllText($envFile, $prefix + ($additions -join [Environment]::NewLine) + [Environment]::NewLine, $utf8)
}
docker compose up -d --build --wait
if ($LASTEXITCODE -ne 0) { throw 'The workspace failed to start. Check docker compose logs desk.' }
docker compose exec -T desk python3 import-papers.py
if ($LASTEXITCODE -ne 0) { throw 'Paper import did not complete. Review the import output.' }
$portSetting = Select-String -Path '.env' -Pattern '^DESK_PORT=(\d+)\s*$' | Select-Object -Last 1
$port = if ($portSetting) { $portSetting.Matches[0].Groups[1].Value } else { '4173' }
Write-Host "Open http://localhost:$port and sign in as owner. Passwords are in workspace-site\.env"
