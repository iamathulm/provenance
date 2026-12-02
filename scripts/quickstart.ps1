# Provenance quickstart for Windows: checks what usually goes wrong, then starts the whole stack.
# Run from the repository root:  powershell -ExecutionPolicy Bypass -File scripts\quickstart.ps1
# Works in Windows PowerShell 5.1 and PowerShell 7.

# Not "Stop": Windows PowerShell 5.1 turns any stderr line from docker (including compose's progress
# output) into a terminating error. Every native call below is checked through $LASTEXITCODE.
$ErrorActionPreference = "Continue"
Set-Location (Split-Path -Parent $PSScriptRoot)

function Stop-WithFix([string]$problem, [string]$fix) {
    Write-Host ""
    Write-Host "  $problem" -ForegroundColor Red
    Write-Host "  Fix: $fix"
    exit 1
}

function Get-EnvValue([string]$name) {
    $line = Get-Content .env | Where-Object { $_ -match "^\s*$name\s*=" } | Select-Object -First 1
    if (-not $line) { return "" }
    return ($line -replace "^\s*$name\s*=\s*", "").Trim().Trim('"').Trim("'")
}

$started = Get-Date
Write-Host "Provenance quickstart"

# 1. Docker is installed and running.
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithFix "Docker is not installed." "Install Docker Desktop (https://www.docker.com/products/docker-desktop/), start it, and run this again."
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-WithFix "Docker is installed but not running." "Start Docker Desktop, wait until it says it is running, and run this again."
}
Write-Host "  [ok] Docker is running"

# 2. .env exists (copied from .env.example on first run).
if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
    Write-Host "  [ok] Created .env from .env.example"
}

# 3. The web port is free, unless this stack already holds it.
$port = Get-EnvValue "WEB_PORT"
if (-not $port) { $port = "3000" }
$ours = (docker compose port web 3000 2>$null) -match ":$port$"
if (-not $ours) {
    $listener = Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue
    if ($listener) {
        Stop-WithFix "Port $port is in use by another program." "Close that program, or add WEB_PORT=3001 to .env and run this again."
    }
}
Write-Host $(if ($ours) { "  [ok] Port $port already serves this stack" } else { "  [ok] Port $port is free" })

# 4. A session secret (48 random characters) for this machine.
if (-not (Get-EnvValue "SESSION_SECRET")) {
    $bytes = New-Object byte[] 36
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = [Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_").TrimEnd("=")
    # @(...): a one-line .env comes back as a string, and string + string would join the lines.
    $content = @(Get-Content .env | Where-Object { $_ -notmatch "^\s*SESSION_SECRET\s*=" })
    Set-Content .env -Value ($content + "SESSION_SECRET=$secret") -Encoding ascii
    Write-Host "  [ok] Generated SESSION_SECRET in .env"
}

# 5. The Groq key, if there is one (never printed).
$key = Get-EnvValue "GROQ_API_KEY"
if (-not $key) {
    Write-Host "  [!!] No GROQ_API_KEY: search, upload and sources work; chat answers need a free key" -ForegroundColor Yellow
    Write-Host "       from https://console.groq.com/keys (paste it into .env, then run this again)."
} else {
    $status = 0
    try {
        $response = Invoke-WebRequest -Uri "https://api.groq.com/openai/v1/models" -UseBasicParsing `
            -Headers @{ Authorization = "Bearer $key" } -TimeoutSec 15
        $status = [int]$response.StatusCode
    } catch {
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    }
    if ($status -eq 401 -or $status -eq 403) {
        Stop-WithFix "Groq rejected GROQ_API_KEY." "Create a fresh key at https://console.groq.com/keys, paste it into .env, and run this again."
    } elseif ($status -ne 200) {
        Write-Host "  [!!] Could not reach Groq to check the key; starting anyway." -ForegroundColor Yellow
    } else {
        Write-Host "  [ok] Groq key works"
    }
}

# 6. Pull the published images (demo snapshot included); build from source only if that fails.
#    Then start; --wait returns once every service is healthy.
Write-Host "Downloading the images (about 500 MB the first time)..."
docker compose pull --quiet
if ($LASTEXITCODE -eq 0) {
    Write-Host "Starting the stack..."
    docker compose up -d --wait
} else {
    Write-Host "  [!!] Could not download the images; building them from source (several minutes)." -ForegroundColor Yellow
    docker compose up -d --wait --build
}
if ($LASTEXITCODE -ne 0) {
    Stop-WithFix "The stack did not become healthy." "Run 'docker compose logs' to see which service failed."
}
$seconds = [int]((Get-Date) - $started).TotalSeconds
$url = "http://localhost:$port"
Write-Host ""
Write-Host "Ready at $url after $seconds s. Sign in with 'Continue as demo user'." -ForegroundColor Green
Start-Process $url
