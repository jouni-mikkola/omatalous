# tools/ci/windows-installer.ps1 SETUP
# Runs the built installer (tools/windows/installer.ps1) the way a person does, without the clicks, and checks what
# they get. Needs an elevated shell and a computer with no Omatalous on it.
#
#   1. A silent install: the service runs, the front page answers, the Start menu and desktop shortcuts open the
#      address with the port of this install, and the app listens to this computer only.
#   2. The setup link carries a one-time code that makes the first user; after that the link is the plain address.
#   3. A silent uninstall removes the service, the program and the shortcuts and keeps the household's data.
#   4. A second install over the kept data, this time with the home network let in: the user is there, the port is
#      the same, the firewall has one rule for private and domain networks, and the computer's own address answers.
#   5. An uninstall with /PURGE removes the data and the firewall rule too.
param([Parameter(Mandatory = $true)][string]$Setup)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$service = 'Omatalous'
$root = Join-Path $env:ProgramFiles 'Omatalous'
$dataRoot = Join-Path $env:ProgramData 'Omatalous'
$db = Join-Path $dataRoot 'data\banking.db'
$logDir = Join-Path $env:RUNNER_TEMP 'installer-logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$startMenu = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\Omatalous.lnk'
$desktop = Join-Path $env:PUBLIC 'Desktop\Omatalous.lnk'

function Fail($message) {
  Write-Host "windows-installer: $message"
  foreach ($dir in $logDir, (Join-Path $dataRoot 'logs')) {
    if (Test-Path $dir) { Get-ChildItem $dir -File | ForEach-Object { Write-Host "--- $($_.Name)"; Get-Content $_.FullName -Tail 60 | Where-Object { $_ -notmatch '#koodi=|[a-z0-9]{4}(-[a-z0-9]{4}){3}' } | Write-Host } }
  }
  exit 1
}
function Say($message) { Write-Host "windows-installer: $message" }

function Health($address) {
  try { return (Invoke-RestMethod -Uri "http://$address/api/health" -TimeoutSec 2).ok -eq $true } catch { return $false }
}
function Install($name, $more) {
  $started = Get-Date
  $run = Start-Process $Setup -ArgumentList (@('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$logDir\$name.log`"") + $more) -Wait -PassThru
  if ($run.ExitCode -ne 0) { Fail "the installer ended with $($run.ExitCode)" }
  $svc = Get-CimInstance Win32_Service -Filter "Name='$service'"
  if (-not $svc -or $svc.State -ne 'Running') { Fail "after the install the service is $($svc.State)" }
  return [int]((Get-Date) - $started).TotalSeconds
}
function Uninstall($more) {
  $exe = Join-Path $root 'unins000.exe'
  if (-not (Test-Path $exe)) { Fail "no uninstaller at $exe" }
  $run = Start-Process $exe -ArgumentList (@('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') + $more) -Wait -PassThru
  if ($run.ExitCode -ne 0) { Fail "the uninstaller ended with $($run.ExitCode)" }
  # the uninstaller works on from a copy of itself
  $until = (Get-Date).AddSeconds(90)
  while ((Test-Path $root) -and (Get-Date) -lt $until) { Start-Sleep -Seconds 1 }
  if (Get-Service $service -ErrorAction SilentlyContinue) { Fail 'the service is still there after the uninstall' }
  if (Get-ScheduledTask -TaskName 'Omatalous maintenance' -ErrorAction SilentlyContinue) { Fail 'the maintenance task is still there after the uninstall' }
  if (Test-Path $root) { Fail "$root is still there after the uninstall: $((Get-ChildItem $root -Recurse -Name | Select-Object -First 10) -join ', ')" }
  foreach ($link in $startMenu, $desktop) { if (Test-Path $link) { Fail "$link is still there after the uninstall" } }
}
function Port {
  $port = (Get-Content (Join-Path $dataRoot 'omatalous.env') | Where-Object { $_ -match '^PORT=(\d+)$' } | ForEach-Object { $Matches[1] }) | Select-Object -First 1
  if (-not $port) { Fail 'the settings file names no port' }
  return $port
}
function Setting($key) {
  (Get-Content (Join-Path $dataRoot 'omatalous.env') | Where-Object { $_ -match "^$key=(.*)$" } | ForEach-Object { $Matches[1] }) | Select-Object -First 1
}
function Helper {
  $installed = (Get-ChildItem (Join-Path $root 'versions') -Directory | Select-Object -First 1).FullName
  $out = & (Join-Path $installed 'node.exe') (Join-Path $installed 'dist\win-helper.js') @args
  if ($LASTEXITCODE -ne 0) { Fail "the helper ($args) ended with $LASTEXITCODE" }
  return ($out | Select-Object -Last 1)
}
# the headers the app's own page sends with a request that changes something
function Page($port) { @{ Origin = "http://localhost:$port"; 'X-Requested-With' = 'fetch' } }
function Rule { Get-NetFirewallRule -DisplayName $service -ErrorAction SilentlyContinue }
# the address of this computer in its network
$own = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress

if ((Test-Path $root) -or (Test-Path $dataRoot)) { Fail "there is an Omatalous on this computer already ($root or $dataRoot)" }
Say "the installer is $([math]::Round((Get-Item $Setup).Length / 1MB, 1)) MB"

# First make the settings path unusable. A failed helper must fail even a silent installation.
$blocked = Join-Path $dataRoot 'omatalous.env'
New-Item -ItemType Directory -Force $blocked | Out-Null
$bad = Start-Process $Setup -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru
if ($bad.ExitCode -ne 20) { Fail "a failed install returned $($bad.ExitCode)" }
Remove-Item -LiteralPath $blocked

# 1
$seconds = Install 'first' @()
if (Select-String -Path "$logDir\first.log" -SimpleMatch '#koodi=' -Quiet) { Fail 'the setup address reached the installer log' }
$port = Port
if (-not (Health "127.0.0.1:$port")) { Fail "/api/health does not answer on port $port" }
$page = Invoke-WebRequest -Uri "http://localhost:$port/" -TimeoutSec 10
if ($page.StatusCode -ne 200 -or $page.Content -notmatch '<title>[^<]*Omatalous') { Fail "the front page answered $($page.StatusCode) without the app's title" }
$shell = New-Object -ComObject WScript.Shell
foreach ($link in $startMenu, $desktop) {
  if (-not (Test-Path $link)) { Fail "no shortcut at $link" }
  $target = $shell.CreateShortcut($link).TargetPath
  if (-not $target -or -not (Test-Path $target)) { Fail "$link points at '$target', which is not there" }
  $address = (Get-Content $target | Where-Object { $_ -match '^URL=(.*)$' } | ForEach-Object { $Matches[1] }) | Select-Object -First 1
  if ($address -ne "http://localhost:$port/") { Fail "$link opens '$address', the app is on port $port" }
}
if (-not (Test-Path (Join-Path $root 'omatalous.ico'))) { Fail 'the shortcuts have no icon file' }
if (-not (Get-ScheduledTask -TaskName 'Omatalous maintenance' -ErrorAction SilentlyContinue)) { Fail 'the install made no maintenance task' }
if ((Setting 'HOST') -ne '127.0.0.1') { Fail "a plain install listens on $(Setting 'HOST')" }
if (Rule) { Fail 'a plain install made a firewall rule' }
if ($own -and (Health "${own}:$port")) { Fail "a plain install answers on $own" }
$entry = Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object { $_.DisplayName -eq 'Omatalous' }
if (-not $entry) { Fail 'Windows does not list Omatalous among the installed apps' }
Say "installed in $seconds s: version $($entry.DisplayVersion) answers on port $port, and both shortcuts open http://localhost:$port/"

# 2
$link = Helper setup-link
if ($link -notmatch "^http://localhost:$port/#koodi=([a-z0-9]{4}(-[a-z0-9]{4}){3})$") { Fail 'the setup link has the wrong form' }
$body = @{ code = $Matches[1]; username = 'aino'; displayName = 'Aino'; password = 'laituri-kanootti-7421'; confirm = 'laituri-kanootti-7421' } | ConvertTo-Json
# -Quiet returns a boolean per file. Two false values form a non-empty array, true in a condition.
foreach ($file in Get-ChildItem "$dataRoot\logs" -File) {
  if (Select-String -LiteralPath $file.FullName -Pattern '(?<![a-z0-9])[a-z0-9]{4}(-[a-z0-9]{4}){3}(?![a-z0-9])' -Quiet) { Fail 'a setup code reached the service log' }
}
$made = Invoke-WebRequest -Uri "http://localhost:$port/api/auth/setup" -Method Post -Body $body -ContentType 'application/json' -Headers (Page $port) -SkipHttpErrorCheck -TimeoutSec 20
if ($made.StatusCode -ne 200) { Fail "the code of the setup link did not make the first user: $($made.StatusCode) $($made.Content)" }
$link = Helper setup-link
if ($link -ne "http://localhost:$port/") { Fail 'expected the plain address after setup' }
Say 'the setup link carries a code that makes the first user, and is the plain address after that'

# 3
Uninstall @()
if (-not (Test-Path $db)) { Fail 'the uninstall removed the database' }
if (Test-Path "$db-wal") { Fail 'the uninstall left banking.db-wal behind: the server was not stopped cleanly' }
Say "uninstalled: the service, $root and the shortcuts are gone, the data stays"

# 4
$seconds = Install 'second' @('/MERGETASKS=lan')
if ((Port) -ne $port) { Fail "the second install moved to port $(Port)" }
if (-not (Health "127.0.0.1:$port")) { Fail 'no health answer after the second install' }
$state = Invoke-RestMethod -Uri "http://localhost:$port/api/auth/state" -TimeoutSec 10
if ($state.needsSetup -ne $false) { Fail 'the second install does not know the first user' }
$login = Invoke-WebRequest -Uri "http://localhost:$port/api/auth/login" -Method Post -Body (@{ username = 'aino'; password = 'laituri-kanootti-7421' } | ConvertTo-Json) -ContentType 'application/json' -Headers (Page $port) -SkipHttpErrorCheck -TimeoutSec 20
if ($login.StatusCode -ne 200) { Fail "the first user cannot sign in after the second install: $($login.StatusCode)" }
if ((Setting 'HOST') -ne '0.0.0.0') { Fail "with the home network let in the app listens on $(Setting 'HOST')" }
$rule = Rule
if (-not $rule -or @($rule).Count -ne 1) { Fail "there are $(@($rule).Count) firewall rules named $service" }
if ($rule.Enabled -ne 'True' -or $rule.Direction -ne 'Inbound' -or $rule.Action -ne 'Allow') { Fail "the firewall rule is $($rule.Enabled) $($rule.Direction) $($rule.Action)" }
if ("$($rule.Profile)" -match 'Public|Any' -or "$($rule.Profile)" -notmatch 'Private') { Fail "the firewall rule is for the profiles $($rule.Profile)" }
$rulePort = ($rule | Get-NetFirewallPortFilter).LocalPort
if ($rulePort -ne $port) { Fail "the firewall rule opens port $rulePort, the app is on $port" }
if ($own -and -not (Health "${own}:$port")) { Fail "with the home network let in the app does not answer on $own" }
Say "installed again in $seconds s over the kept data: the user signs in, port $port is open to private and domain networks, and $own answers"

# 5
Uninstall @('/PURGE')
if (Test-Path $dataRoot) { Fail "$dataRoot is still there after /PURGE" }
if (Rule) { Fail 'the firewall rule is still there after the uninstall' }
Say 'uninstalled with /PURGE: the data and the firewall rule are gone too'
exit 0
