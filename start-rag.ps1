# ==========================================================
# RAG-ENGINE + LM STUDIO - Windows PowerShell 5.1+
# ==========================================================

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$FRONTEND_URL = "http://localhost:3000"

# Oletusarvot (ylikirjoitetaan .env-tiedostosta, jos loytyy)
$PROJECT_DIR  = ""
$LM_URL       = "http://127.0.0.1:1234"
$EMBED_MODEL  = ""
$CHAT_MODEL   = ""

$DOCKER_PATHS = @(
    "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
    "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe"
)

$LM_STUDIO_PATHS = @(
    "$env:LOCALAPPDATA\Programs\LM Studio\LM Studio.exe",
    "$env:ProgramFiles\LM Studio\LM Studio.exe"
)

function Find-DotEnvFile {
    $candidates = @()
    if ($PSScriptRoot) {
        $candidates += (Join-Path $PSScriptRoot ".env")
        $candidates += (Join-Path (Split-Path -Parent $PSScriptRoot) ".env")
    }
    if ($env:USERPROFILE) {
        $candidates += (Join-Path $env:USERPROFILE "Documents\GitHub\rag-engine\.env")
    }

    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        if ($candidate -and (Test-Path $candidate)) {
            return $candidate
        }
    }
    return $null
}

function Read-DotEnv {
    param([string]$Path)
    $map = @{}
    if (-not $Path -or (-not (Test-Path $Path))) { return $map }

    foreach ($line in (Get-Content -Path $Path -Encoding UTF8)) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
        $idx = $trimmed.IndexOf("=")
        if ($idx -lt 1) { continue }

        $key = $trimmed.Substring(0, $idx).Trim()
        $val = $trimmed.Substring($idx + 1).Trim()

        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            if ($val.Length -ge 2) {
                $val = $val.Substring(1, $val.Length - 2)
            }
        }
        $map[$key] = $val
    }
    return $map
}

function Stop-WithError {
    param([string]$Message)
    Write-Host "`nVIRHE: $Message" -ForegroundColor Red
    Read-Host "Paina Enter lopettaaksesi"
    exit 1
}

function Test-Docker {
    & docker info 1>$null 2>$null
    return ($LASTEXITCODE -eq 0)
}

function Get-LmApiModels {
    try {
        $r = Invoke-RestMethod -Uri "$LM_URL/v1/models" -TimeoutSec 3 -ErrorAction Stop
        if ($null -ne $r.data) {
            return @($r.data | ForEach-Object { $_.id })
        }
    } catch {}
    return @()
}

function Test-LMStudio {
    try {
        $r = Invoke-RestMethod -Uri "$LM_URL/v1/models" -TimeoutSec 3 -ErrorAction Stop
        return ($null -ne $r.data)
    } catch {
        return $false
    }
}

function Get-LmsCommand {
    $cmd = Get-Command lms -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $fallback = "$env:USERPROFILE\.lmstudio\bin\lms.exe"
    if (Test-Path $fallback) { return $fallback }

    return $null
}

function Test-ModelReady {
    param(
        [string]$LmsPath,
        [string]$ModelQuery
    )
    if (-not $ModelQuery) { return $false }

    $baseName  = ($ModelQuery -split "@")[0]
    $shortName = ($baseName -split "/")[-1]

    if ($LmsPath) {
        try {
            $psText = (& $LmsPath ps 2>$null) -join "`n"
            if ($psText -match [regex]::Escape($ModelQuery) -or
                $psText -match [regex]::Escape($baseName) -or
                $psText -match [regex]::Escape($shortName)) {
                return $true
            }
        } catch {}
    }

    $apiIds = Get-LmApiModels
    foreach ($id in $apiIds) {
        if ($id -eq $ModelQuery -or $id -like "*$baseName*" -or $id -like "*$shortName*") {
            return $true
        }
    }

    return $false
}

function Add-LmModelToMemory {
    param(
        [string]$LmsPath,
        [string]$ModelQuery
    )
    if (-not $ModelQuery) { return $false }

    if (Test-ModelReady -LmsPath $LmsPath -ModelQuery $ModelQuery) {
        return $true
    }

    if (-not $LmsPath) { return $false }

    Write-Host "Ladataan muistiin: $ModelQuery..." -ForegroundColor Yellow

    Start-Process -FilePath $LmsPath -ArgumentList "load `"$ModelQuery`" --yes" -Wait -WindowStyle Hidden
    Start-Sleep -Seconds 2

    if (Test-ModelReady -LmsPath $LmsPath -ModelQuery $ModelQuery) {
        return $true
    }

    $baseName = ($ModelQuery -split "@")[0]
    try {
        $lsLines = & $LmsPath ls 2>$null
        $matchedLine = $lsLines | Where-Object { $_ -match [regex]::Escape($baseName) } | Select-Object -First 1
        if ($matchedLine) {
            $exactKey = ($matchedLine.Trim() -split "\s{2,}")[0].Trim()
            if ($exactKey -and ($exactKey -ne $ModelQuery)) {
                Start-Process -FilePath $LmsPath -ArgumentList "load `"$exactKey`" --yes" -Wait -WindowStyle Hidden
                Start-Sleep -Seconds 2
            }
        }
    } catch {}

    return (Test-ModelReady -LmsPath $LmsPath -ModelQuery $ModelQuery)
}

$envFile = Find-DotEnvFile
if (-not $envFile) {
    Stop-WithError ".env-tiedostoa ei loytynyt. Lisaa se projektikansioon ja maarita PROJECT_DIR."
}

$envMap = Read-DotEnv -Path $envFile
if ($envMap.ContainsKey("PROJECT_DIR") -and $envMap["PROJECT_DIR"]) {
    $PROJECT_DIR = $envMap["PROJECT_DIR"]
}
if (-not $PROJECT_DIR) {
    Stop-WithError "PROJECT_DIR puuttuu .env-tiedostosta ($envFile)."
}

$COMPOSE_FILE = Join-Path $PROJECT_DIR "docker-compose.yml"
if (-not (Test-Path $COMPOSE_FILE)) {
    Stop-WithError "Tiedostoa '$COMPOSE_FILE' ei loydy."
}

if ($envMap.ContainsKey("EMBED_MODEL") -and $envMap["EMBED_MODEL"]) {
    $EMBED_MODEL = $envMap["EMBED_MODEL"]
}
if ($envMap.ContainsKey("LLM_MODEL") -and $envMap["LLM_MODEL"]) {
    $CHAT_MODEL = $envMap["LLM_MODEL"]
}
if ($envMap.ContainsKey("LLM_BASE_URL") -and ($envMap["LLM_BASE_URL"] -match ":(?<port>\d+)")) {
    $LM_URL = "http://127.0.0.1:$($Matches['port'])"
}

# ----------------------------------------------------------
# 1. Docker Desktop ja Engine
# ----------------------------------------------------------
Write-Host "`n[1/5] Docker..." -ForegroundColor Cyan

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithError "Docker CLI ei loydy PATHista."
}

if (-not (Test-Docker)) {
    $dockerExe = $DOCKER_PATHS | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $dockerExe) {
        Stop-WithError "Docker Desktop.exe:ta ei loydy."
    }

    Start-Process -FilePath $dockerExe -WindowStyle Minimized

    $ready = $false
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 2
        if (Test-Docker) { $ready = $true; break }
    }

    if (-not $ready) {
        Stop-WithError "Docker Engine ei kaynnistynyt ajoissa."
    }
}
Write-Host "Docker valmis." -ForegroundColor Green

# ----------------------------------------------------------
# 2. LM Studio ja mallit
# ----------------------------------------------------------
Write-Host "`n[2/5] LM Studio ja mallit..." -ForegroundColor Cyan

$lmsPath = Get-LmsCommand

if (-not (Test-LMStudio)) {
    $lmExe = $LM_STUDIO_PATHS | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($lmExe) {
        Start-Process -FilePath "cmd.exe" -ArgumentList "/c start `"`" `"$lmExe`"" -WindowStyle Hidden
    }

    for ($i = 0; $i -lt 25; $i++) {
        if (Test-LMStudio) { break }
        Start-Sleep -Seconds 2
    }

    if (-not (Test-LMStudio) -and $lmsPath) {
        $port = ([Uri]$LM_URL).Port
        Start-Process -FilePath $lmsPath -ArgumentList "server start --port $port" -WindowStyle Hidden
        for ($i = 0; $i -lt 15; $i++) {
            if (Test-LMStudio) { break }
            Start-Sleep -Seconds 2
        }
    }
}

if (Test-LMStudio) {
    if (-not $lmsPath) { $lmsPath = Get-LmsCommand }

    if ($EMBED_MODEL) {
        $embedOk = Add-LmModelToMemory -LmsPath $lmsPath -ModelQuery $EMBED_MODEL
        if ($embedOk) {
            Write-Host "Embedding-malli valmis: $EMBED_MODEL" -ForegroundColor Green
        } else {
            Write-Host "Huomio: '$EMBED_MODEL' ei loytynyt tai lataus epaonnistui." -ForegroundColor Yellow
        }
    }

    if ($CHAT_MODEL) {
        $chatOk = Add-LmModelToMemory -LmsPath $lmsPath -ModelQuery $CHAT_MODEL
        if ($chatOk) {
            Write-Host "Kielimalli valmis: $CHAT_MODEL" -ForegroundColor Green
        } else {
            Write-Host "Huomio: '$CHAT_MODEL' ei loytynyt tai lataus epaonnistui." -ForegroundColor Yellow
        }
    }
} else {
    Write-Host "Huomio: LM Studio API ei vastaa ($LM_URL)." -ForegroundColor Yellow
}

# ----------------------------------------------------------
# 3. Docker Compose (qdrant ja backend)
# ----------------------------------------------------------
Write-Host "`n[3/5] Kaynnistetaan qdrant ja backend..." -ForegroundColor Cyan

Push-Location $PROJECT_DIR
try {
    & docker compose stop frontend 1>$null 2>$null

    & docker compose --progress plain up -d qdrant backend 2>&1 | ForEach-Object {
        if ($_ -match "Container\s+\S+\s+(Started|Running|Created|Recreated)") {
            Write-Host " - $_"
        }
    }
    if ($LASTEXITCODE -ne 0) {
        Stop-WithError "docker compose up -d epaonnistui."
    }
} finally {
    Pop-Location
}
Write-Host "Kontit valmiit." -ForegroundColor Green

# ----------------------------------------------------------
# 4. VS Code (kaynnistaa Frontend dev -taskin kansion avauduttua)
# ----------------------------------------------------------
Write-Host "`n[4/5] Avataan VS Code..." -ForegroundColor Cyan

if (Get-Command code -ErrorAction SilentlyContinue) {
    Start-Process -FilePath "code" -ArgumentList "`"$PROJECT_DIR`"" -WindowStyle Hidden
    Write-Host "VS Code avattu (Frontend dev kaynnistyy VS Codessa)." -ForegroundColor Green
} else {
    Write-Host "Huomio: 'code'-komentoa ei loydy PATHista." -ForegroundColor Yellow
}

# ----------------------------------------------------------
# 5. Valmis
# ----------------------------------------------------------
Write-Host "`n[5/5] Valmis!" -ForegroundColor Cyan
Write-Host "Frontend : $FRONTEND_URL (katso tarkka portti VS Coden terminaalista)"
Write-Host "Backend  : http://localhost:8000"
Write-Host "Qdrant   : http://localhost:6333/dashboard"

Read-Host "`nPaina Enter sulkeaksesi"