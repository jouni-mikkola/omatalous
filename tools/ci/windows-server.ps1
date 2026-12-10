# tools/ci/windows-server.ps1
# Starts the built server bundle on Windows with an empty data folder and checks what a service install leans on:
#
#   1. /api/health answers on 127.0.0.1, and how long the first answer took.
#   2. Left alone, the process stays small and uses no processor time (printed, with limits far above the targets so a
#      busy runner does not fail the run).
#   3. Ctrl+C ends it with exit code 0 and leaves no -wal file beside the database.
#
# Run from the repository root after `pnpm build`. WIN_SERVER_PORT is the port (18080).
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$bundle = Join-Path $root 'apps\server\dist\node.js'
if (-not (Test-Path $bundle)) { throw "No ${bundle}: run pnpm build first." }

$port = if ($env:WIN_SERVER_PORT) { $env:WIN_SERVER_PORT } else { '18080' }
$tmpRoot = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }
$work = Join-Path $tmpRoot "win-server-$PID"
New-Item -ItemType Directory -Force -Path (Join-Path $work 'data') | Out-Null
$log = Join-Path $work 'server.log'

$env:DATA_DIR = Join-Path $work 'data'
$env:APP_SECRET_FILE = Join-Path $work 'secrets\app_secret'
$env:PORT = $port
$env:HOST = '127.0.0.1'
$env:NODE_ENV = 'production'
$env:TZ = 'Europe/Helsinki'

function Fail($message) {
  Write-Host "windows-server: $message"
  if (Test-Path $log) { Write-Host '--- the server log'; Get-Content $log -Tail 60 | Write-Host }
  exit 1
}

# a console of its own, so Ctrl+C can be sent to it without reaching this script
$node = (Get-Command node).Source
$started = Get-Date
$shell = Start-Process -FilePath $env:ComSpec -ArgumentList '/d', '/c', "`"`"$node`" --disable-warning=ExperimentalWarning `"$bundle`" > `"$log`" 2>&1`"" -WorkingDirectory $work -WindowStyle Hidden -PassThru

$health = $null
$deadline = $started.AddSeconds(120)
while ((Get-Date) -lt $deadline) {
  try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 2
    if ($health.ok) { break }
  } catch { $health = $null }
  if ($shell.HasExited) { Fail "the server ended before it answered (exit code $($shell.ExitCode))" }
  Start-Sleep -Milliseconds 100
}
if (-not ($health -and $health.ok)) { Fail '/api/health did not answer ok within 120 s' }
$coldMs = [int]((Get-Date) - $started).TotalMilliseconds

$server = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($shell.Id) AND Name='node.exe'" | Select-Object -First 1
if (-not $server) { Fail 'no node.exe under the started shell' }
$proc = Get-Process -Id $server.ProcessId
# the handle is opened now: the exit code of a process is readable only through a handle taken while it ran
$null = $proc.Handle

Start-Sleep -Seconds 5
$proc.Refresh()
$cpuBefore = $proc.TotalProcessorTime.TotalMilliseconds
Start-Sleep -Seconds 20
$proc.Refresh()
$idleCpuMs = [int]($proc.TotalProcessorTime.TotalMilliseconds - $cpuBefore)
$rssMb = [math]::Round($proc.WorkingSet64 / 1MB, 1)
$privateMb = [math]::Round($proc.PrivateMemorySize64 / 1MB, 1)
$pageMs = [int](Measure-Command { Invoke-WebRequest -Uri "http://127.0.0.1:$port/" -TimeoutSec 10 | Out-Null }).TotalMilliseconds

Write-Host "windows-server: first health answer after $coldMs ms"
Write-Host "windows-server: idle working set $rssMb MB, private $privateMb MB"
Write-Host "windows-server: processor time over 20 idle seconds $idleCpuMs ms"
Write-Host "windows-server: the front page answered in $pageMs ms"
if ($env:GITHUB_STEP_SUMMARY) {
  "| Windows server | |`n|---|---|`n| first health answer | $coldMs ms |`n| idle working set | $rssMb MB |`n| idle private memory | $privateMb MB |`n| processor time, 20 idle s | $idleCpuMs ms |`n| front page | $pageMs ms |" | Add-Content $env:GITHUB_STEP_SUMMARY
}
if ($rssMb -gt 300) { Fail "idle working set $rssMb MB is over 300 MB" }
if ($idleCpuMs -gt 2000) { Fail "the idle server used $idleCpuMs ms of processor time in 20 s" }

$sender = Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList '-NoProfile', '-File', (Join-Path $PSScriptRoot 'windows-ctrl-c.ps1'), $proc.Id -NoNewWindow -Wait -PassThru
if ($sender.ExitCode -ne 0) { Fail "sending Ctrl+C failed (exit code $($sender.ExitCode))" }
if (-not $proc.WaitForExit(20000)) {
  Stop-Process -Id $proc.Id -Force
  Fail 'the server was still running 20 s after Ctrl+C'
}
if ($proc.ExitCode -ne 0) { Fail "the server ended with exit code $($proc.ExitCode) after Ctrl+C, not 0" }
$db = Join-Path $env:DATA_DIR 'banking.db'
if (-not (Test-Path $db)) { Fail "no database at $db" }
foreach ($suffix in '-wal', '-shm') {
  if (Test-Path "$db$suffix") { Fail "banking.db$suffix was left behind" }
}
Write-Host 'windows-server: Ctrl+C ended the server with exit code 0 and no -wal file'
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
exit 0
