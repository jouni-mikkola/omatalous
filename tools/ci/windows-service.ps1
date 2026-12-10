# tools/ci/windows-service.ps1 PAYLOAD
# Installs the Windows service from an assembled payload folder (tools/windows/payload.mjs) with the helper, the way
# the installer does, and checks what a household leans on. Needs an elevated shell, as the runner's is.
#
#   1. `helper install`: the service runs under its own account, starts with Windows, and /api/health answers.
#   2. The data and secrets folders give ordinary users nothing.
#   3. A user made on the command line is there after the service stopped and started; a stop leaves no -wal file.
#   4. The computer's own name is an address of the app, another name is refused (421).
#   5. A killed node.exe comes back by itself.
#   6. `helper uninstall` removes the service and keeps the data folder; with --purge the folder goes.
param([Parameter(Mandatory = $true)][string]$Payload)
$ErrorActionPreference = 'Stop'

$service = 'Omatalous'
$root = Join-Path $env:ProgramFiles 'Omatalous'
$dataRoot = Join-Path $env:ProgramData 'Omatalous'
$node = Join-Path $Payload 'node.exe'
$helper = Join-Path $Payload 'dist\win-helper.js'

function Fail($message) {
  Write-Host "windows-service: $message"
  $logs = Join-Path $dataRoot 'logs'
  if (Test-Path $logs) {
    Get-ChildItem $logs -File | ForEach-Object { Write-Host "--- $($_.Name)"; Get-Content $_.FullName -Tail 40 | Write-Host }
  }
  # the later steps of the job install their own: what this one left would fail them too, and hide which step broke
  try { & $node $helper uninstall --purge *> $null; Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue } catch { }
  exit 1
}
function Say($message) { Write-Host "windows-service: $message" }

function Health($port) {
  try { return (Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 2).ok -eq $true } catch { return $false }
}
function WaitHealth($port, $seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) { if (Health $port) { return $true }; Start-Sleep -Milliseconds 500 }
  return $false
}
# the node.exe programs started from a version folder: the server, the maintenance task's helper and the command lines it runs
function InstalledNodes { Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*\Omatalous\versions\*' } }
# the server's node.exe: the one the service's wrapper started. The task's command lines run the same bundle.
function ServerProcess {
  $wrapper = (Get-CimInstance Win32_Service -Filter "Name='$service'").ProcessId
  if (-not $wrapper) { return $null }
  InstalledNodes | Where-Object { $_.ParentProcessId -eq $wrapper -and $_.CommandLine -like '*dist\node.js*' } | Select-Object -First 1
}
# the installed server's command line, with the service's own settings
function Invoke-App {
  $installed = (Get-ChildItem (Join-Path $root 'versions') -Directory | Select-Object -First 1).FullName
  $env:DATA_DIR = Join-Path $dataRoot 'data'
  $env:APP_SECRET_FILE = Join-Path $dataRoot 'secrets\app_secret'
  & (Join-Path $installed 'node.exe') --disable-warning=ExperimentalWarning "--env-file=$(Join-Path $dataRoot 'omatalous.env')" (Join-Path $installed 'dist\node.js') @args
  if ($LASTEXITCODE -ne 0) { Fail "the command line ($args) ended with $LASTEXITCODE" }
}

# 1
$started = Get-Date
& $node $helper install
if ($LASTEXITCODE -ne 0) { Fail "helper install ended with $LASTEXITCODE" }
$installMs = [int]((Get-Date) - $started).TotalMilliseconds
$svc = Get-CimInstance Win32_Service -Filter "Name='$service'"
if (-not $svc) { Fail 'no service after the install' }
if ($svc.State -ne 'Running') { Fail "the service is $($svc.State)" }
if ($svc.StartName -ne "NT SERVICE\$service") { Fail "the service runs as $($svc.StartName)" }
if ($svc.StartMode -ne 'Auto') { Fail "the service start mode is $($svc.StartMode)" }
$settings = Get-Content (Join-Path $dataRoot 'omatalous.env')
$port = ($settings | Where-Object { $_ -match '^PORT=(\d+)$' } | ForEach-Object { $Matches[1] }) | Select-Object -First 1
if (-not $port) { Fail 'the settings file names no port' }
if (-not (Health $port)) { Fail "/api/health does not answer on port $port" }
Say "installed and healthy on port $port in $installMs ms, as $($svc.StartName)"

# 2: S-1-5-32-545 Users, S-1-1-0 Everyone, S-1-5-11 Authenticated Users, S-1-5-4 Interactive
$open = 'S-1-5-32-545', 'S-1-1-0', 'S-1-5-11', 'S-1-5-4'
foreach ($dir in 'data', 'secrets', 'logs', 'updates', 'journal') {
  $path = Join-Path $dataRoot $dir
  $rules = (Get-Acl $path).GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
  $bad = $rules | Where-Object { $open -contains $_.IdentityReference.Value }
  if ($bad) { Fail "$path gives access to $(($bad | ForEach-Object { $_.IdentityReference.Value }) -join ', ')" }
}
$updates = (Get-Acl (Join-Path $dataRoot 'updates')).Access | Where-Object { $_.IdentityReference.Value -like "*\$service" }
if ($updates) { Fail 'the service account reaches the updates folder' }
& icacls (Join-Path $dataRoot 'data') | Write-Host
Say 'ordinary users have no access to the data folders'

# 3
Invoke-App user create aino --admin --name Aino | Out-Null
# The maintenance task runs the app's command line every minute, and that holds the database open for a moment. The
# last program to close a database removes its -wal file, so a stop during such a moment leaves the file to the command
# line (seen once on a slow runner, 3 s after a full minute). The task is off and its run over while the stop is judged.
$schtasks = Join-Path $env:SystemRoot 'System32\schtasks.exe'
$task = 'Omatalous maintenance'
& $schtasks /Change /TN $task /DISABLE | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'the maintenance task could not be switched off' }
& $schtasks /End /TN $task | Out-Null
$server = ServerProcess
if (-not $server) { Fail 'no node.exe of the service' }
$until = (Get-Date).AddSeconds(30)
while (InstalledNodes | Where-Object { $_.ProcessId -ne $server.ProcessId }) {
  if ((Get-Date) -gt $until) { Fail 'a run of the maintenance task did not end' }
  Start-Sleep -Milliseconds 500
}
Stop-Service $service
$db = Join-Path $dataRoot 'data\banking.db'
if (-not (Test-Path $db)) { Fail "no database at $db" }
if (Test-Path "$db-wal") { Fail 'a stop left banking.db-wal behind: the server was not stopped cleanly' }
Start-Service $service
& $schtasks /Change /TN $task /ENABLE | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'the maintenance task could not be switched on again' }
if (-not (WaitHealth $port 60)) { Fail 'no health answer after the service started again' }
$users = Invoke-App user list | Out-String
if ($users -notmatch '(?m)^aino\s+admin') { Fail "the user is gone after a restart: $users" }
Say 'a stop is clean, and a user is there after the restart'

# 4
function HostStatus($name) {
  (Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/meta" -Headers @{ Host = "${name}:$port" } -SkipHttpErrorCheck -TimeoutSec 5).StatusCode
}
$own = $env:COMPUTERNAME.ToLower()
foreach ($name in $own, "$own.local", 'localhost') {
  $status = HostStatus $name
  if ($status -ne 401) { Fail "a request by the name $name got $status, not 401" }
}
$status = HostStatus 'other.example'
if ($status -ne 421) { Fail "a request by another name got $status, not 421" }
Say "the computer's own name is an address of the app, another name is refused"

# 5
$before = ServerProcess
if (-not $before) { Fail 'no node.exe of the service' }
Start-Sleep -Seconds 10
$idle = Get-Process -Id $before.ProcessId
Say "idle working set of the service's node.exe $([math]::Round($idle.WorkingSet64 / 1MB, 1)) MB"
Stop-Process -Id $before.ProcessId -Force
$killed = Get-Date
$back = $false
while (((Get-Date) - $killed).TotalSeconds -lt 120) {
  $now = ServerProcess
  if ($now -and $now.ProcessId -ne $before.ProcessId -and (Health $port)) { $back = $true; break }
  Start-Sleep -Seconds 1
}
if (-not $back) { Fail 'the server did not come back within 120 s of being killed' }
Say "a killed server was back in $([int]((Get-Date) - $killed).TotalSeconds) s"

# 6
& $node $helper uninstall
if ($LASTEXITCODE -ne 0) { Fail "helper uninstall ended with $LASTEXITCODE" }
if (Get-Service $service -ErrorAction SilentlyContinue) { Fail 'the service is still there after the uninstall' }
if (-not (Test-Path $db)) { Fail 'the uninstall removed the database' }
& $node $helper install
if ($LASTEXITCODE -ne 0) { Fail "a second install over the kept data ended with $LASTEXITCODE" }
$users = Invoke-App user list | Out-String
if ($users -notmatch '(?m)^aino\s+admin') { Fail "the user is gone after a reinstall: $users" }
& $node $helper uninstall --purge
if ($LASTEXITCODE -ne 0) { Fail "helper uninstall --purge ended with $LASTEXITCODE" }
if (Test-Path $dataRoot) { Fail "$dataRoot is still there after --purge" }
Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue
Say 'uninstall keeps the data, a reinstall finds it, and --purge removes it'
exit 0
