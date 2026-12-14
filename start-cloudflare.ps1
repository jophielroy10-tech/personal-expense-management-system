<#
.SYNOPSIS
  Starts the Express backend, Vite frontend, and Cloudflare Quick Tunnel for Personal Finance Manager.

.DESCRIPTION
  Launches:
    1. Express API server strictly on http://127.0.0.1:3000
    2. Vite frontend dev server on http://0.0.0.0:5173 (proxying /api to http://127.0.0.1:3000)
    3. Cloudflare Quick Tunnel forwarding HTTPS traffic to http://127.0.0.1:5173

  Stops all launched child processes cleanly on Ctrl+C or if any service exits unexpectedly.
#>

[CmdletBinding()]
param(
  [switch]$TunnelOnly,
  [switch]$Restart,
  [int]$StartupTimeoutSeconds = 30,
  [int]$TunnelTimeoutSeconds = 45
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ServerDir = Join-Path $ProjectRoot 'server'
$ClientDir = Join-Path $ProjectRoot 'client'
$LogDir = Join-Path $env:TEMP ('pfm-cloudflare-' + $PID)

function Find-Executable {
  param(
    [string]$Name,
    [string[]]$FallbackPaths = @()
  )

  $cmd = Get-Command $Name -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source) {
    return $cmd.Source
  }

  foreach ($candidate in $FallbackPaths) {
    if (Test-Path $candidate) {
      return $candidate
    }
  }

  return $null
}

function Test-PortInUse {
  param([int]$Port)

  $listeners = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
  if ($listeners) {
    $pids = ($listeners | Select-Object -ExpandProperty OwningProcess -Unique) -join ', '
    return @{ InUse = $true; Details = "PID(s): $pids" }
  }

  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $asyncResult = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    if ($asyncResult.AsyncWaitHandle.WaitOne(250, $false)) {
      $client.EndConnect($asyncResult) | Out-Null
      return @{ InUse = $true; Details = 'Active local listener detected on 127.0.0.1' }
    }
  } catch {
    # Port is not accepting connections
  } finally {
    $client.Dispose()
  }

  return @{ InUse = $false; Details = '' }
}

function Test-HttpReady {
  param([string]$Url)

  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
    return ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500)
  } catch {
    return $false
  }
}

function Get-ExpenserBackendStatus {
  try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2
    if ($health.success -eq $true -and $health.service -eq 'personal-finance-manager-api') {
      $caps = @()
      if ($health.PSObject.Properties.Name -contains 'capabilities' -and $health.capabilities) {
        $caps = @($health.capabilities)
      }
      $upToDate = ($caps -contains 'password-reset') -and ($caps -contains 'superadmin') -and ($caps -contains 'advanced-superadmin') -and ($caps -contains 'smart-expense-scanner')
      return @{ Ready = $true; UpToDate = $upToDate }
    }
  } catch {
    # Not responding cleanly
  }
  return @{ Ready = $false; UpToDate = $false }
}

function Stop-ListeningPort {
  param([int]$Port)

  $listeners = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
  if ($listeners) {
    $pids = $listeners | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $pids) {
      if ($procId -gt 0 -and $procId -ne $PID) {
        Write-Host "Stopping existing process on port $Port (PID $procId)..." -ForegroundColor Yellow
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
      }
    }
    Start-Sleep -Milliseconds 800
  }
}

function Wait-ForService {
  param(
    [string]$Name,
    [string]$Url,
    [System.Diagnostics.Process]$Process,
    [string]$StdErrLog,
    [int]$TimeoutSeconds
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $Process.Refresh()
    if ($Process.HasExited) {
      $null = $Process.WaitForExit(500)
      $errTail = ''
      if (Test-Path $StdErrLog) {
        $errTail = (Get-Content -Path $StdErrLog -Tail 20 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
      }
      throw "$Name exited unexpectedly (exit code $($Process.ExitCode)).`n$errTail"
    }

    if (Test-HttpReady -Url $Url) {
      return
    }

    Start-Sleep -Milliseconds 400
  }

  throw "Timed out after ${TimeoutSeconds}s waiting for $Name at $Url."
}

function Stop-ChildProcess {
  param(
    [string]$Label,
    [System.Diagnostics.Process]$Process
  )

  if ($null -eq $Process) {
    return
  }

  try {
    $Process.Refresh()
    if (-not $Process.HasExited) {
      Write-Host "Stopping $Label (PID $($Process.Id))..." -ForegroundColor Yellow
      Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue
      $null = $Process.WaitForExit(3000)
    }
  } catch {
    # Ignore shutdown races when child already exited
  }
}

$NodeExe = Find-Executable -Name 'node'
if (-not $NodeExe) {
  Write-Error 'Node.js is not installed or not in PATH. Install Node.js >= 22 first.'
  exit 1
}

$CloudflaredExe = Find-Executable -Name 'cloudflared' -FallbackPaths @(
  'C:\Program Files (x86)\cloudflared\cloudflared.exe',
  'C:\Program Files\cloudflared\cloudflared.exe'
)
if (-not $CloudflaredExe) {
  Write-Error 'cloudflared.exe was not found. Install it (e.g. winget install --id Cloudflare.cloudflared -e) and retry.'
  exit 1
}

$ServerEntry = Join-Path $ServerDir 'src\server.js'
$ViteEntry = Join-Path $ClientDir 'node_modules\vite\bin\vite.js'
$ServerEnvPath = Join-Path $ServerDir '.env'

if (-not (Test-Path $ServerEntry)) {
  Write-Error "Backend entrypoint not found: $ServerEntry"
  exit 1
}
if (-not (Test-Path (Join-Path $ServerDir 'node_modules'))) {
  Write-Error 'Backend dependencies are missing. Run "npm run install:all" first.'
  exit 1
}
if (-not (Test-Path $ViteEntry)) {
  Write-Error 'Frontend dependencies are missing. Run "npm run install:all" first.'
  exit 1
}
if (-not (Test-Path $ServerEnvPath)) {
  Write-Error 'server\.env is missing. Copy server\.env.example to server\.env and set SESSION_SECRET first.'
  exit 1
}

if ($Restart) {
  Stop-ListeningPort -Port 3000
  Stop-ListeningPort -Port 5173
}

$ReuseExistingLocal = $false
$port3000Status = Test-PortInUse -Port 3000
$port5173Status = Test-PortInUse -Port 5173
$backendStatus = Get-ExpenserBackendStatus
$existingBackendHealthy = $backendStatus.Ready
$existingFrontendHealthy = Test-HttpReady -Url 'http://127.0.0.1:5173/'

if ($existingBackendHealthy -and -not $backendStatus.UpToDate) {
  if ($TunnelOnly) {
    Write-Error 'The Express server running on http://127.0.0.1:3000 is an outdated process missing the latest /api/admin/* Superadmin routes. Run "cd d:\expenser; .\start-cloudflare.ps1 -Restart" to replace it cleanly with the updated server.'
    exit 1
  }
  Write-Host 'Detected outdated Express backend on http://127.0.0.1:3000. Restarting local services with latest routes...' -ForegroundColor Yellow
  Stop-ListeningPort -Port 3000
  Stop-ListeningPort -Port 5173
  $port3000Status = Test-PortInUse -Port 3000
  $port5173Status = Test-PortInUse -Port 5173
  $backendStatus = Get-ExpenserBackendStatus
  $existingBackendHealthy = $backendStatus.Ready
  $existingFrontendHealthy = Test-HttpReady -Url 'http://127.0.0.1:5173/'
}

if ($TunnelOnly) {
  if (-not ($existingBackendHealthy -and $existingFrontendHealthy)) {
    Write-Error 'TunnelOnly mode requires both Express (http://127.0.0.1:3000/api/health) and Vite (http://127.0.0.1:5173) to be running already. Start them with "npm run dev" or run .\start-cloudflare.ps1 without -TunnelOnly.'
    exit 1
  }
  $ReuseExistingLocal = $true
} elseif ($port3000Status.InUse -or $port5173Status.InUse) {
  if ($existingBackendHealthy -and $existingFrontendHealthy) {
    $ReuseExistingLocal = $true
  } else {
    foreach ($portCheck in @(
      @{ Port = 3000; Name = 'Express Backend'; Status = $port3000Status },
      @{ Port = 5173; Name = 'Vite Frontend'; Status = $port5173Status }
    )) {
      if ($portCheck.Status.InUse) {
        Write-Error "Port $($portCheck.Port) ($($portCheck.Name)) is already in use ($($portCheck.Status.Details)). Run .\start-cloudflare.ps1 -Restart or stop existing processes manually."
        exit 1
      }
    }
  }
}

New-Item -ItemType Directory -Path $LogDir -Force | Out-Null

$BackendOutLog = Join-Path $LogDir 'backend-stdout.log'
$BackendErrLog = Join-Path $LogDir 'backend-stderr.log'
$FrontendOutLog = Join-Path $LogDir 'frontend-stdout.log'
$FrontendErrLog = Join-Path $LogDir 'frontend-stderr.log'
$TunnelOutLog = Join-Path $LogDir 'cloudflared-stdout.log'
$TunnelErrLog = Join-Path $LogDir 'cloudflared-stderr.log'

$BackendProc = $null
$FrontendProc = $null
$TunnelProc = $null

try {
  if ($ReuseExistingLocal) {
    Write-Host '[1/3] Detected already-running Express backend on http://127.0.0.1:3000.' -ForegroundColor Green
    Write-Host '[2/3] Detected already-running Vite frontend on http://127.0.0.1:5173 (attaching tunnel without duplicates).' -ForegroundColor Green
  } else {
    Write-Host '[1/3] Starting Express backend on http://127.0.0.1:3000...' -ForegroundColor Cyan
    $BackendProc = Start-Process -FilePath $NodeExe `
      -ArgumentList 'src/server.js' `
      -WorkingDirectory $ServerDir `
      -RedirectStandardOutput $BackendOutLog `
      -RedirectStandardError $BackendErrLog `
      -NoNewWindow `
      -PassThru

    Wait-ForService -Name 'Express Backend' `
      -Url 'http://127.0.0.1:3000/api/health' `
      -Process $BackendProc `
      -StdErrLog $BackendErrLog `
      -TimeoutSeconds $StartupTimeoutSeconds
    Write-Host '      Express backend is healthy.' -ForegroundColor Green

    Write-Host '[2/3] Starting Vite frontend on http://0.0.0.0:5173 (localhost http://127.0.0.1:5173)...' -ForegroundColor Cyan
    $FrontendProc = Start-Process -FilePath $NodeExe `
      -ArgumentList 'node_modules/vite/bin/vite.js' `
      -WorkingDirectory $ClientDir `
      -RedirectStandardOutput $FrontendOutLog `
      -RedirectStandardError $FrontendErrLog `
      -NoNewWindow `
      -PassThru

    Wait-ForService -Name 'Vite Frontend' `
      -Url 'http://127.0.0.1:5173/' `
      -Process $FrontendProc `
      -StdErrLog $FrontendErrLog `
      -TimeoutSeconds $StartupTimeoutSeconds
    Write-Host '      Vite frontend is ready.' -ForegroundColor Green
  }

  Write-Host '[3/3] Starting Cloudflare Quick Tunnel -> http://127.0.0.1:5173...' -ForegroundColor Cyan
  $TunnelProc = Start-Process -FilePath $CloudflaredExe `
    -ArgumentList 'tunnel', '--url', 'http://127.0.0.1:5173', '--no-autoupdate' `
    -WorkingDirectory $ProjectRoot `
    -RedirectStandardOutput $TunnelOutLog `
    -RedirectStandardError $TunnelErrLog `
    -NoNewWindow `
    -PassThru

  $PublicUrl = $null
  $TunnelDeadline = (Get-Date).AddSeconds($TunnelTimeoutSeconds)
  $UrlPattern = 'https://[a-z0-9-]+\.trycloudflare\.com'

  while ((Get-Date) -lt $TunnelDeadline) {
    $TunnelProc.Refresh()
    if ($TunnelProc.HasExited) {
      $null = $TunnelProc.WaitForExit(500)
      $tunnelTail = (Get-Content -Path $TunnelErrLog -Tail 25 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
      throw "cloudflared exited unexpectedly (exit code $($TunnelProc.ExitCode)).`n$tunnelTail"
    }

    foreach ($logFile in @($TunnelErrLog, $TunnelOutLog)) {
      if (Test-Path $logFile) {
        $rawText = Get-Content -Path $logFile -Raw -ErrorAction SilentlyContinue
        if ($rawText -match $UrlPattern) {
          $PublicUrl = $Matches[0]
          break
        }
      }
    }

    if ($PublicUrl) {
      break
    }

    Start-Sleep -Milliseconds 400
  }

  if (-not $PublicUrl) {
    $tunnelTail = (Get-Content -Path $TunnelErrLog -Tail 25 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
    throw "Timed out waiting for Cloudflare Quick Tunnel URL.`n$tunnelTail"
  }

  $TunnelHost = ([System.Uri]$PublicUrl).Host
  Write-Host "      Assigned $TunnelHost. Waiting for edge registration and DNS propagation..." -ForegroundColor Cyan

  $EdgeRegistered = $false
  $EdgeDnsReady = $false
  $LocalDnsReady = $false
  $ReadyDeadline = (Get-Date).AddSeconds(30)

  while ((Get-Date) -lt $ReadyDeadline) {
    $TunnelProc.Refresh()
    if ($TunnelProc.HasExited) {
      $null = $TunnelProc.WaitForExit(500)
      $tunnelTail = (Get-Content -Path $TunnelErrLog -Tail 25 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
      throw "cloudflared exited unexpectedly (exit code $($TunnelProc.ExitCode)).`n$tunnelTail"
    }

    if (-not $EdgeRegistered) {
      foreach ($logFile in @($TunnelErrLog, $TunnelOutLog)) {
        if (Test-Path $logFile) {
          $rawText = Get-Content -Path $logFile -Raw -ErrorAction SilentlyContinue
          if ($rawText -match 'Registered tunnel connection') {
            $EdgeRegistered = $true
            break
          }
        }
      }
    }

    if (-not $EdgeDnsReady) {
      $cfDns = Resolve-DnsName -Name $TunnelHost -Server '1.1.1.1' -DnsOnly -NoHostsFile -QuickTimeout -ErrorAction SilentlyContinue
      if ($cfDns) {
        $EdgeDnsReady = $true
      }
    }

    if ($EdgeRegistered -and $EdgeDnsReady) {
      break
    }

    Start-Sleep -Milliseconds 700
  }

  $null = & ipconfig.exe /flushdns 2>$null
  Start-Sleep -Seconds 1
  $localDnsCheck = Resolve-DnsName -Name $TunnelHost -DnsOnly -QuickTimeout -ErrorAction SilentlyContinue
  if ($localDnsCheck) {
    $LocalDnsReady = $true
  }

  Write-Host ''
  Write-Host '====================================================================' -ForegroundColor Green
  Write-Host '  Personal Finance Manager is live via Cloudflare Quick Tunnel' -ForegroundColor Green
  Write-Host "  Public Share URL  : $PublicUrl" -ForegroundColor White
  Write-Host "  Friend Sign-Up    : $PublicUrl/register" -ForegroundColor White
  Write-Host '  Local Frontend    : http://127.0.0.1:5173' -ForegroundColor Gray
  Write-Host '  Local Backend API : http://127.0.0.1:3000 (proxied via Vite /api)' -ForegroundColor Gray
  Write-Host "  Runtime logs      : $LogDir" -ForegroundColor Gray
  if ($EdgeDnsReady -and -not $LocalDnsReady) {
    Write-Host ''
    Write-Host "  WARNING: Cloudflare DNS resolves $TunnelHost, but your local ISP DNS returned NXDOMAIN." -ForegroundColor Yellow
    Write-Host '  Enable "Use secure DNS -> Cloudflare (1.1.1.1)" in Edge/Chrome Settings if your browser shows NXDOMAIN.' -ForegroundColor Yellow
  } elseif (-not $EdgeRegistered) {
    Write-Host ''
    Write-Host "  NOTE: Tunnel URL assigned, edge registration still warming up. Wait ~5-10s before opening." -ForegroundColor Yellow
  }
  if ($ReuseExistingLocal) {
    Write-Host '  Press Ctrl+C to stop Cloudflare Tunnel (keeps existing localhost running).' -ForegroundColor Yellow
  } else {
    Write-Host '  Press Ctrl+C to stop all services cleanly.' -ForegroundColor Yellow
  }
  Write-Host '====================================================================' -ForegroundColor Green
  Write-Host ''

  while ($true) {
    if ($BackendProc) {
      $BackendProc.Refresh()
      if ($BackendProc.HasExited) {
        $null = $BackendProc.WaitForExit(500)
        $tail = (Get-Content -Path $BackendErrLog -Tail 15 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
        throw "Express backend stopped unexpectedly (exit code $($BackendProc.ExitCode)).`n$tail"
      }
    }
    if ($FrontendProc) {
      $FrontendProc.Refresh()
      if ($FrontendProc.HasExited) {
        $null = $FrontendProc.WaitForExit(500)
        $tail = (Get-Content -Path $FrontendErrLog -Tail 15 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
        throw "Vite frontend stopped unexpectedly (exit code $($FrontendProc.ExitCode)).`n$tail"
      }
    }
    $TunnelProc.Refresh()
    if ($TunnelProc.HasExited) {
      $null = $TunnelProc.WaitForExit(500)
      $tail = (Get-Content -Path $TunnelErrLog -Tail 15 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
      throw "cloudflared stopped unexpectedly (exit code $($TunnelProc.ExitCode)).`n$tail"
    }
    Start-Sleep -Milliseconds 500
  }
} finally {
  Write-Host ''
  Write-Host 'Shutting down services...' -ForegroundColor Yellow
  Stop-ChildProcess -Label 'Cloudflare Tunnel' -Process $TunnelProc
  Stop-ChildProcess -Label 'Vite Frontend' -Process $FrontendProc
  Stop-ChildProcess -Label 'Express Backend' -Process $BackendProc
  Write-Host 'All managed services stopped.' -ForegroundColor Green
}
