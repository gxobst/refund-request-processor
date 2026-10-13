<#
.SYNOPSIS
    Launcher script for the AI Refund Request Processor (Backend + Frontend).

.DESCRIPTION
    Starts the FastAPI multi-agent backend and Vite React frontend using pure PowerShell.
    Supports running all services, individual services, tests, seeding, and setup.

.PARAMETER Mode
    Execution mode: 'all' (default), 'backend', 'frontend', 'langfuse', 'setup', 'seed', 'test', 'test-backend', 'test-frontend', 'build', 'help'.

.PARAMETER HostAddress
    Host IP address to bind services to. Default: 127.0.0.1.

.PARAMETER BackendPort
    Port for the FastAPI backend server. Default: 8000.

.PARAMETER FrontendPort
    Port for the Vite frontend server. Default: 5173.

.PARAMETER NewWindows
    Launch backend and frontend in separate dedicated PowerShell windows.

.PARAMETER NoBrowser
    Do not automatically open the browser when launching services.

.EXAMPLE
    .\start.ps1
    Starts both backend and frontend in the current terminal.

.EXAMPLE
    .\start.ps1 -Mode backend
    Runs only the FastAPI backend server.

.EXAMPLE
    .\start.ps1 -Mode setup
    Installs backend/frontend dependencies and seeds mock DynamoDB orders.

.EXAMPLE
    .\start.ps1 -NewWindows
    Launches backend and frontend in separate PowerShell windows.
#>

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet("all", "backend", "frontend", "langfuse", "setup", "seed", "test", "test-backend", "test-offline", "test-aws", "test-frontend", "test-e2e", "typecheck", "generate-types", "build", "stop", "help")]
    [string]$Mode = "all",

    [Parameter()]
    [string]$HostAddress = "127.0.0.1",

    [Parameter()]
    [int]$BackendPort = 8000,

    [Parameter()]
    [int]$FrontendPort = 5173,

    [Parameter()]
    [switch]$Restart,

    [Parameter()]
    [switch]$Force,

    [Parameter()]
    [switch]$NewWindows,

    [Parameter()]
    [switch]$NoBrowser
)

# Root directory of repository
$RootDir = $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"

# Ensure environment Path includes machine and user paths + local tool directories
$localBin = Join-Path $env:USERPROFILE ".local\bin"
$localNode = Join-Path $env:LOCALAPPDATA "node"
$pathsToAdd = @($localBin, $localNode)

foreach ($p in $pathsToAdd) {
    if ((Test-Path $p) -and ($env:Path -notlike "*$p*")) {
        $env:Path = "$p;$env:Path"
    }
}

# Recursively terminate a process and all its children
function Stop-ProcessTree([int]$ParentId) {
    try {
        Get-CimInstance Win32_Process -Filter "ParentProcessId = $ParentId" -ErrorAction SilentlyContinue | ForEach-Object {
            Stop-ProcessTree -ParentId $_.ProcessId
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
        Stop-Process -Id $ParentId -Force -ErrorAction SilentlyContinue
    } catch {
        # Process may have already exited
    }
}

# Verify required executables
function Assert-CommandAvailable([string]$CommandName, [string]$InstallHint) {
    $cmd = Get-Command $CommandName -ErrorAction SilentlyContinue
    if (-not $cmd) {
        Write-Host " [ERROR] Required command '$CommandName' was not found in PATH." -ForegroundColor Red
        Write-Host "         $InstallHint" -ForegroundColor Yellow
        exit 1
    }
}

# Inspect if a port is currently listening and return process details
function Get-PortOwner([int]$Port) {
    try {
        $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn -and $conn.OwningProcess) {
            $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
            $cmdLine = ""
            try {
                $cmdLine = (Get-CimInstance Win32_Process -Filter "ProcessId = $($conn.OwningProcess)" -ErrorAction SilentlyContinue).CommandLine
            } catch {}
            return [PSCustomObject]@{
                Port = $Port
                ProcessId = $conn.OwningProcess
                ProcessName = if ($proc) { $proc.ProcessName } else { "Unknown" }
                CommandLine = $cmdLine
            }
        }
    } catch {}
    return $null
}

# Test if an HTTP endpoint returns a healthy response
function Test-HttpHealthy([string]$Url, [int]$TimeoutSeconds = 2) {
    try {
        $res = Invoke-RestMethod -Uri $Url -Method Get -TimeoutSec $TimeoutSeconds -ErrorAction SilentlyContinue
        return $true
    } catch {
        return $false
    }
}

# Cleanly free a port if occupied
function Ensure-PortClean([int]$Port, [string]$ServiceName) {
    $owner = Get-PortOwner -Port $Port
    if (-not $owner) {
        return $true
    }

    Write-Host " [PORT-CHECK] Port $Port ($ServiceName) is held by PID $($owner.ProcessId) ($($owner.ProcessName))." -ForegroundColor Yellow
    Write-Host "              Terminating existing process to prevent WinError 10013 socket conflict..." -ForegroundColor Cyan
    Stop-ProcessTree -ParentId $owner.ProcessId
    Start-Sleep -Seconds 1

    $remaining = Get-PortOwner -Port $Port
    if ($remaining) {
        Stop-Process -Id $remaining.ProcessId -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
    }
    Write-Host "              Port $Port is now clear." -ForegroundColor Green
    return $true
}

# Ensure Docker daemon is running and launch local Langfuse stack
function Start-DockerAndLangfuse([switch]$VerboseOutput) {
    $dockerCmd = Get-Command "docker" -ErrorAction SilentlyContinue
    if (-not $dockerCmd) {
        if ($VerboseOutput) {
            Write-Host " [WARN] 'docker' command was not found in PATH." -ForegroundColor Yellow
            Write-Host "        Install Docker Desktop to enable local Langfuse tracing." -ForegroundColor Yellow
        }
        return $false
    }

    $dockerRunning = $false
    try {
        $version = & docker info --format "{{.ServerVersion}}" 2>$null
        if ($LASTEXITCODE -eq 0 -and $version) {
            $dockerRunning = $true
        }
    } catch {}

    if (-not $dockerRunning) {
        Write-Host " [DOCKER] Docker daemon is not running. Attempting to start Docker Desktop..." -ForegroundColor Cyan

        $dockerDesktopPaths = @(
            "C:\Program Files\Docker\Docker\resources\com.docker.backend.exe",
            "C:\Program Files\Docker\Docker\Docker Desktop.exe",
            "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
        )
        $started = $false
        foreach ($ddPath in $dockerDesktopPaths) {
            if (Test-Path $ddPath) {
                try {
                    Start-Process $ddPath -WindowStyle Hidden -ErrorAction SilentlyContinue
                    $started = $true
                    break
                } catch {}
            }
        }

        if ($started) {
            Write-Host "          Waiting for Docker daemon to initialize..." -ForegroundColor Yellow
            $retries = 15
            while ($retries -gt 0 -and -not $dockerRunning) {
                Start-Sleep -Seconds 2
                try {
                    $version = & docker info --format "{{.ServerVersion}}" 2>$null
                    if ($LASTEXITCODE -eq 0 -and $version) {
                        $dockerRunning = $true
                        break
                    }
                } catch {}
                $retries--
            }
        }
    }

    if (-not $dockerRunning) {
        Write-Host " [WARN] Docker daemon could not be reached. Proceeding without local Langfuse tracing." -ForegroundColor Yellow
        return $false
    }

    $composeFile = Join-Path $RootDir "docker-compose.langfuse.yml"
    if (-not (Test-Path $composeFile)) {
        Write-Host " [WARN] docker-compose.langfuse.yml not found at $composeFile" -ForegroundColor Yellow
        return $false
    }

    Write-Host " [LANGFUSE] Starting local Langfuse stack via Docker Compose..." -ForegroundColor Cyan
    try {
        & docker compose -f $composeFile up -d 2>$null
        if ($LASTEXITCODE -ne 0) {
            Write-Host " [WARN] 'docker compose up -d' exited with non-zero status. Proceeding..." -ForegroundColor Yellow
            return $false
        }
    } catch {
        Write-Host " [WARN] Failed to execute docker compose: $($_.Exception.Message)" -ForegroundColor Yellow
        return $false
    }

    $langfuseReady = $false
    $retries = 8
    while ($retries -gt 0 -and -not $langfuseReady) {
        $langfuseReady = Test-HttpHealthy "http://localhost:3000" 2
        if ($langfuseReady) { break }
        Start-Sleep -Seconds 1
        $retries--
    }

    if ($langfuseReady) {
        Write-Host " [LANGFUSE] Langfuse dashboard live at http://localhost:3000" -ForegroundColor Green
        Write-Host "            Traces URL: http://localhost:3000/project/cmv4ipiu40006yehlz76ztpb1/traces" -ForegroundColor Green
        Write-Host "            Credentials: admin@example.com / Password123!456" -ForegroundColor DarkGray
        return $true
    } else {
        Write-Host " [LANGFUSE] Containers started; Langfuse web service initializing in background." -ForegroundColor Yellow
        return $true
    }
}

# Display Help
if ($Mode -eq "help") {
    Write-Host ""
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "            AI REFUND REQUEST PROCESSOR - START SCRIPT           " -ForegroundColor Cyan
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Usage:" -ForegroundColor Yellow
    Write-Host "  .\start.ps1 [-Mode <mode>] [-HostAddress <ip>] [-BackendPort <port>] [-FrontendPort <port>] [-Restart] [-NewWindows] [-NoBrowser]"
    Write-Host ""
    Write-Host "Available Modes:" -ForegroundColor Yellow
    Write-Host "  all            (Default) Launch Docker + Langfuse, FastAPI backend, and Vite frontend" -ForegroundColor Green
    Write-Host "  backend        Run only the FastAPI backend server (port 8000)" -ForegroundColor Green
    Write-Host "  frontend       Run only the Vite frontend dev server (port 5173)" -ForegroundColor Green
    Write-Host "  langfuse       Start Docker and local Langfuse tracing stack (port 3000)" -ForegroundColor Green
    Write-Host "  stop           Stop active backend, frontend, and Langfuse Docker containers" -ForegroundColor Green
    Write-Host "  setup          Install uv/python deps, npm packages, and seed DynamoDB" -ForegroundColor Green
    Write-Host "  seed           Seed mock order records into DynamoDB" -ForegroundColor Green
    Write-Host "  test           Run all offline backend and frontend tests" -ForegroundColor Green
    Write-Host "  test-backend   Run backend offline test suite (pytest -m 'not aws')" -ForegroundColor Green
    Write-Host "  test-offline   Run backend offline test suite (pytest -m 'not aws')" -ForegroundColor Green
    Write-Host "  test-aws       Run backend live AWS integration tests (pytest -m 'aws')" -ForegroundColor Green
    Write-Host "  test-frontend  Run frontend unit and component tests (vitest)" -ForegroundColor Green
    Write-Host "  test-e2e       Run Playwright browser end-to-end test suite" -ForegroundColor Green
    Write-Host "  typecheck      Run TypeScript strict typecheck (tsc --noEmit)" -ForegroundColor Green
    Write-Host "  generate-types Regenerate frontend types from openapi.yaml" -ForegroundColor Green
    Write-Host "  build          Build production frontend bundle into frontend/dist" -ForegroundColor Green
    Write-Host "  help           Display this help screen" -ForegroundColor Green
    Write-Host ""
    Write-Host "Flags:" -ForegroundColor Yellow
    Write-Host "  -Restart       Terminate existing listeners on ports 8000/5173 before starting" -ForegroundColor Cyan
    Write-Host "  -Force         Force cleanup of occupied ports" -ForegroundColor Cyan
    Write-Host "  -NewWindows    Launch backend and frontend in separate dedicated windows" -ForegroundColor Cyan
    Write-Host "  -NoBrowser     Do not automatically open browser on startup" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "Examples:" -ForegroundColor Yellow
    Write-Host "  .\start.ps1                         # Start backend + frontend (auto-detects if running)"
    Write-Host "  .\start.ps1 -Restart                # Stop existing instances and start fresh"
    Write-Host "  .\start.ps1 -Mode stop              # Stop any running instances on ports 8000/5173"
    Write-Host "  .\start.ps1 -NewWindows             # Start backend + frontend in separate windows"
    Write-Host "  .\start.ps1 -Mode backend           # Start only backend"
    Write-Host "  .\start.ps1 -Mode setup             # Install dependencies and seed mock DB"
    Write-Host ""
    exit 0
}

# Mode: Setup
if ($Mode -eq "setup") {
    Write-Host "--- [SETUP] Installing Backend Dependencies via uv ---" -ForegroundColor Cyan
    Assert-CommandAvailable "uv" "Install uv via: powershell -ExecutionPolicy ByPass -c 'irm https://astral.sh/uv/install.ps1 | iex'"
    Push-Location $BackendDir
    try {
        uv sync
    } finally {
        Pop-Location
    }

    Write-Host "`n--- [SETUP] Installing Frontend Dependencies via npm ---" -ForegroundColor Cyan
    Assert-CommandAvailable "npm" "Install Node.js from https://nodejs.org"
    Push-Location $FrontendDir
    try {
        npm install
    } finally {
        Pop-Location
    }

    Write-Host "`n--- [SETUP] Seeding DynamoDB Mock Orders ---" -ForegroundColor Cyan
    Push-Location $BackendDir
    try {
        uv run python -m app.db.seed
    } finally {
        Pop-Location
    }

    Write-Host "`n[SUCCESS] Setup complete! You can now run .\start.ps1 to start the application." -ForegroundColor Green
    exit 0
}

# Mode: Seed
if ($Mode -eq "seed") {
    Write-Host "--- Seeding DynamoDB Mock Orders ---" -ForegroundColor Cyan
    Assert-CommandAvailable "uv" "Install uv"
    Push-Location $BackendDir
    try {
        uv run python -m app.db.seed
    } finally {
        Pop-Location
    }
    Write-Host "[SUCCESS] Seeding complete." -ForegroundColor Green
    exit 0
}

# Mode: Test
if ($Mode -eq "test" -or $Mode -eq "test-backend" -or $Mode -eq "test-offline" -or $Mode -eq "test-frontend") {
    if ($Mode -eq "test" -or $Mode -eq "test-backend" -or $Mode -eq "test-offline") {
        Write-Host "--- Running Backend Offline Tests (pytest -m 'not aws') ---" -ForegroundColor Cyan
        Assert-CommandAvailable "uv" "Install uv"
        Push-Location $BackendDir
        try {
            uv run pytest -m "not aws"
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[FAIL] Backend offline tests failed." -ForegroundColor Red
                if ($Mode -eq "test-backend" -or $Mode -eq "test-offline") { exit $LASTEXITCODE }
            } else {
                Write-Host "[PASS] Backend offline tests passed." -ForegroundColor Green
            }
        } finally {
            Pop-Location
        }
    }

    if ($Mode -eq "test" -or $Mode -eq "test-frontend") {
        Write-Host "`n--- Running Frontend Tests (vitest) ---" -ForegroundColor Cyan
        Assert-CommandAvailable "npm" "Install npm"
        Push-Location $FrontendDir
        try {
            npm run test:run
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[FAIL] Frontend tests failed." -ForegroundColor Red
                exit $LASTEXITCODE
            } else {
                Write-Host "[PASS] Frontend tests passed." -ForegroundColor Green
            }
        } finally {
            Pop-Location
        }
    }
    exit 0
}

# Mode: Test Live AWS
if ($Mode -eq "test-aws") {
    Write-Host "--- Running Backend Live AWS Integration Tests (pytest -m 'aws') ---" -ForegroundColor Cyan
    Assert-CommandAvailable "uv" "Install uv"
    Push-Location $BackendDir
    try {
        uv run pytest -m "aws"
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[FAIL] Live AWS integration tests failed." -ForegroundColor Red
            exit $LASTEXITCODE
        } else {
            Write-Host "[PASS] Live AWS integration tests passed." -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }
    exit 0
}

# Mode: Test Playwright E2E
if ($Mode -eq "test-e2e") {
    Write-Host "--- Running Playwright Browser End-to-End Tests ---" -ForegroundColor Cyan
    Assert-CommandAvailable "npm" "Install npm"
    Push-Location $FrontendDir
    try {
        npm run test:e2e
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[FAIL] Playwright E2E tests failed." -ForegroundColor Red
            exit $LASTEXITCODE
        } else {
            Write-Host "[PASS] Playwright E2E tests passed." -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }
    exit 0
}

# Mode: TypeScript Typecheck
if ($Mode -eq "typecheck") {
    Write-Host "--- Running Frontend Strict Typecheck (tsc --noEmit) ---" -ForegroundColor Cyan
    Assert-CommandAvailable "npm" "Install npm"
    Push-Location $FrontendDir
    try {
        npm run typecheck
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[FAIL] Typecheck failed." -ForegroundColor Red
            exit $LASTEXITCODE
        } else {
            Write-Host "[PASS] Typecheck clean (0 errors)." -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }
    exit 0
}

# Mode: Generate Types
if ($Mode -eq "generate-types") {
    Write-Host "--- Regenerating TypeScript Types from openapi.yaml ---" -ForegroundColor Cyan
    Assert-CommandAvailable "npm" "Install npm"
    Push-Location $FrontendDir
    try {
        npm run generate:types
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[FAIL] Type generation failed." -ForegroundColor Red
            exit $LASTEXITCODE
        } else {
            Write-Host "[PASS] Types generated successfully." -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }
    exit 0
}

# Mode: Build
if ($Mode -eq "build") {
    Write-Host "--- Building Frontend Production Assets ---" -ForegroundColor Cyan
    Assert-CommandAvailable "npm" "Install npm"
    Push-Location $FrontendDir
    try {
        npm run build
        if ($LASTEXITCODE -eq 0) {
            Write-Host "[SUCCESS] Frontend build completed in frontend/dist." -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }
    exit 0
}

# Mode: Langfuse Only
if ($Mode -eq "langfuse") {
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "               STARTING DOCKER & LOCAL LANGFUSE                  " -ForegroundColor Cyan
    Write-Host "=================================================================" -ForegroundColor Cyan
    $success = Start-DockerAndLangfuse -VerboseOutput
    if ($success) {
        Write-Host "`n[SUCCESS] Langfuse is running." -ForegroundColor Green
        Write-Host "  Dashboard:   http://localhost:3000" -ForegroundColor Green
        Write-Host "  Traces:      http://localhost:3000/project/cmv4ipiu40006yehlz76ztpb1/traces" -ForegroundColor Green
        Write-Host "  Credentials: admin@example.com / Password123!456`n" -ForegroundColor Green
        if (-not $NoBrowser) {
            Start-Process "http://localhost:3000/project/cmv4ipiu40006yehlz76ztpb1/traces" -ErrorAction SilentlyContinue
        }
    } else {
        Write-Host "`n[FAIL] Could not start Docker and Langfuse." -ForegroundColor Red
        exit 1
    }
    exit 0
}

# Mode: Stop
if ($Mode -eq "stop") {
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "               STOPPING REFUND PROCESSOR SERVICES                " -ForegroundColor Cyan
    Write-Host "=================================================================" -ForegroundColor Cyan

    $backendOwner = Get-PortOwner -Port $BackendPort
    if ($backendOwner) {
        Write-Host "Stopping Backend on port $BackendPort (PID $($backendOwner.ProcessId), $($backendOwner.ProcessName))..." -ForegroundColor Yellow
        Stop-ProcessTree -ParentId $backendOwner.ProcessId
        Write-Host "  Backend stopped." -ForegroundColor Green
    } else {
        Write-Host "  No active process on backend port $BackendPort." -ForegroundColor DarkGray
    }

    $frontendOwner = Get-PortOwner -Port $FrontendPort
    if ($frontendOwner) {
        Write-Host "Stopping Frontend on port $FrontendPort (PID $($frontendOwner.ProcessId), $($frontendOwner.ProcessName))..." -ForegroundColor Yellow
        Stop-ProcessTree -ParentId $frontendOwner.ProcessId
        Write-Host "  Frontend stopped." -ForegroundColor Green
    } else {
        Write-Host "  No active process on frontend port $FrontendPort." -ForegroundColor DarkGray
    }

    # Stop Langfuse Docker containers if running
    $dockerCmd = Get-Command "docker" -ErrorAction SilentlyContinue
    if ($dockerCmd) {
        $composeFile = Join-Path $RootDir "docker-compose.langfuse.yml"
        if (Test-Path $composeFile) {
            try {
                $version = & docker info --format "{{.ServerVersion}}" 2>$null
                if ($LASTEXITCODE -eq 0 -and $version) {
                    Write-Host "Stopping Langfuse Docker containers..." -ForegroundColor Yellow
                    & docker compose -f $composeFile stop 2>$null
                    Write-Host "  Langfuse containers stopped." -ForegroundColor Green
                }
            } catch {}
        }
    }

    Write-Host "[SUCCESS] Cleanup complete." -ForegroundColor Green
    exit 0
}

# Mode: Backend Only
if ($Mode -eq "backend") {
    $backendOwner = Get-PortOwner -Port $BackendPort
    if ($backendOwner) {
        $backendHealthy = Test-HttpHealthy "http://$HostAddress`:$BackendPort/health"
        if ($backendHealthy -and -not $Restart -and -not $Force) {
            Write-Host "[INFO] Backend server is already running and healthy on port $BackendPort (PID $($backendOwner.ProcessId))." -ForegroundColor Green
            Write-Host "       URL: http://$HostAddress`:$BackendPort/docs" -ForegroundColor Green
            Write-Host "       Pass '-Restart' to terminate and restart it." -ForegroundColor Yellow
            exit 0
        }
        Ensure-PortClean -Port $BackendPort -ServiceName "Backend API"
    }

    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "             STARTING FASTAPI BACKEND SERVER                     " -ForegroundColor Cyan
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "  URL:     http://$HostAddress`:$BackendPort" -ForegroundColor Green
    Write-Host "  Docs:    http://$HostAddress`:$BackendPort/docs" -ForegroundColor Green
    Write-Host "  Health:  http://$HostAddress`:$BackendPort/health" -ForegroundColor Green
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "Press Ctrl+C to terminate backend server.`n" -ForegroundColor Yellow

    Assert-CommandAvailable "uv" "Install uv"
    Push-Location $BackendDir
    try {
        uv run uvicorn app.main:app --host $HostAddress --port $BackendPort --reload
    } finally {
        Pop-Location
    }
    exit 0
}

# Mode: Frontend Only
if ($Mode -eq "frontend") {
    $frontendOwner = Get-PortOwner -Port $FrontendPort
    if ($frontendOwner) {
        $frontendHealthy = Test-HttpHealthy "http://$HostAddress`:$FrontendPort"
        if ($frontendHealthy -and -not $Restart -and -not $Force) {
            Write-Host "[INFO] Frontend server is already running on port $FrontendPort (PID $($frontendOwner.ProcessId))." -ForegroundColor Green
            Write-Host "       URL: http://$HostAddress`:$FrontendPort" -ForegroundColor Green
            Write-Host "       Pass '-Restart' to terminate and restart it." -ForegroundColor Yellow
            exit 0
        }
        Ensure-PortClean -Port $FrontendPort -ServiceName "Frontend UI"
    }

    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "               STARTING VITE FRONTEND SERVER                     " -ForegroundColor Cyan
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "  URL:     http://$HostAddress`:$FrontendPort" -ForegroundColor Green
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "Press Ctrl+C to terminate frontend server.`n" -ForegroundColor Yellow

    Assert-CommandAvailable "npm" "Install npm"
    Push-Location $FrontendDir
    try {
        npm run dev -- --host $HostAddress --port $FrontendPort
    } finally {
        Pop-Location
    }
    exit 0
}

# Mode: All (Backend + Frontend)
if ($Mode -eq "all") {
    Assert-CommandAvailable "uv" "Install uv via: powershell -ExecutionPolicy ByPass -c 'irm https://astral.sh/uv/install.ps1 | iex'"
    Assert-CommandAvailable "npm" "Install Node.js from https://nodejs.org"

    # Pre-flight check: ensure dependencies are installed
    if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
        Write-Host "Frontend node_modules not detected. Installing..." -ForegroundColor Yellow
        Push-Location $FrontendDir
        try { npm install } finally { Pop-Location }
    }

    # Pre-flight port checks to prevent WinError 10013 socket collisions
    $backendOwner = Get-PortOwner -Port $BackendPort
    $frontendOwner = Get-PortOwner -Port $FrontendPort

    $backendHealthy = if ($backendOwner) { Test-HttpHealthy "http://$HostAddress`:$BackendPort/health" } else { $false }
    $frontendHealthy = if ($frontendOwner) { Test-HttpHealthy "http://$HostAddress`:$FrontendPort" } else { $false }

    if ($backendOwner -and $frontendOwner -and $backendHealthy -and $frontendHealthy -and -not $Restart -and -not $Force) {
        Write-Host "=================================================================" -ForegroundColor Cyan
        Write-Host "  SERVICES ARE ALREADY RUNNING & HEALTHY (NO RESTART NEEDED)     " -ForegroundColor Green
        Write-Host "=================================================================" -ForegroundColor Cyan
        Write-Host "  Backend API:   http://$HostAddress`:$BackendPort (PID: $($backendOwner.ProcessId))" -ForegroundColor Green
        Write-Host "  API Docs:      http://$HostAddress`:$BackendPort/docs" -ForegroundColor Green
        Write-Host "  Frontend UI:   http://$HostAddress`:$FrontendPort (PID: $($frontendOwner.ProcessId))" -ForegroundColor Green
        Write-Host "  Langfuse:      http://localhost:3000 (Traces & Observability)" -ForegroundColor Green
        Write-Host "=================================================================" -ForegroundColor Cyan
        Write-Host "Tip: Run '.\start.ps1 -Restart' to restart or '.\start.ps1 -Mode stop' to stop them.`n" -ForegroundColor Yellow

        if (-not $NoBrowser) {
            Start-Process "http://$HostAddress`:$FrontendPort" -ErrorAction SilentlyContinue
        }
        exit 0
    }

    # Ensure Docker daemon is running and start local Langfuse stack
    Start-DockerAndLangfuse

    if ($backendOwner) {
        Ensure-PortClean -Port $BackendPort -ServiceName "Backend API"
    }
    if ($frontendOwner) {
        Ensure-PortClean -Port $FrontendPort -ServiceName "Frontend UI"
    }

    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "      STARTING AI REFUND REQUEST PROCESSOR (FULL STACK)         " -ForegroundColor Cyan
    Write-Host "=================================================================" -ForegroundColor Cyan
    Write-Host "  Backend API:   http://$HostAddress`:$BackendPort" -ForegroundColor Green
    Write-Host "  API Docs:      http://$HostAddress`:$BackendPort/docs" -ForegroundColor Green
    Write-Host "  Frontend UI:   http://$HostAddress`:$FrontendPort" -ForegroundColor Green
    Write-Host "  Langfuse:      http://localhost:3000 (Traces & Observability)" -ForegroundColor Green
    Write-Host "=================================================================" -ForegroundColor Cyan

    if ($NewWindows) {
        # Launch each in a separate PowerShell window
        Write-Host "Launching Backend and Frontend in separate PowerShell windows..." -ForegroundColor Yellow
        
        $backendCmd = "Set-Location '$BackendDir'; uv run uvicorn app.main:app --host $HostAddress --port $BackendPort --reload"
        Start-Process pwsh -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'Refund Processor - Backend'; $backendCmd"

        $frontendCmd = "Set-Location '$FrontendDir'; npm run dev -- --host $HostAddress --port $FrontendPort"
        Start-Process pwsh -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'Refund Processor - Frontend'; $frontendCmd"

        if (-not $NoBrowser) {
            Start-Sleep -Seconds 2
            Start-Process "http://$HostAddress`:$FrontendPort"
        }
        Write-Host "`nBoth processes launched. Close their respective windows to stop." -ForegroundColor Green
        exit 0
    }

    # Single-terminal execution with background backend and foreground frontend
    Write-Host "Starting Backend as background process..." -ForegroundColor Yellow
    $backendProcess = Start-Process `
        -FilePath "uv" `
        -ArgumentList "run", "uvicorn", "app.main:app", "--host", $HostAddress, "--port", $BackendPort, "--reload" `
        -WorkingDirectory $BackendDir `
        -PassThru `
        -NoNewWindow

    if (-not $backendProcess -or $backendProcess.HasExited) {
        Write-Host "[ERROR] Failed to start backend server." -ForegroundColor Red
        exit 1
    }
    Write-Host "  Backend running with PID: $($backendProcess.Id)" -ForegroundColor DarkGray

    # Wait 2 seconds for backend initialization
    Start-Sleep -Seconds 2

    if (-not $NoBrowser) {
        Write-Host "Opening browser at http://$HostAddress`:$FrontendPort..." -ForegroundColor Yellow
        Start-Process "http://$HostAddress`:$FrontendPort" -ErrorAction SilentlyContinue
    }

    Write-Host "`nStarting Frontend server in foreground. Press Ctrl+C to terminate both servers.`n" -ForegroundColor Cyan

    Push-Location $FrontendDir
    try {
        # Run frontend in current process; on Ctrl+C, PowerShell triggers finally block
        npm run dev -- --host $HostAddress --port $FrontendPort
    } finally {
        Write-Host "`nShutting down backend and frontend processes..." -ForegroundColor Yellow
        if ($backendProcess -and -not $backendProcess.HasExited) {
            Stop-ProcessTree -ParentId $backendProcess.Id
            Write-Host "  Backend process (PID $($backendProcess.Id)) and child processes stopped." -ForegroundColor DarkGray
        }
        Pop-Location
        Write-Host "All services stopped cleanly." -ForegroundColor Green
    }
}
