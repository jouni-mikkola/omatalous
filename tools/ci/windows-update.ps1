# tools/ci/windows-update.ps1 PAYLOAD NEXT
# The Windows updater, run for real. PAYLOAD is the payload folder of this build (tools/windows/payload.mjs), NEXT the
# payload of the same code built as the next version (tools/ci/windows-next-version.mjs). PAYLOAD is installed as a
# service with a user and the demo household, and NEXT is offered to its helper as a release by a stub on this computer
# (tools/ci/windows-release-stub.mjs; the helper asks it only with OPS_TEST=1). Needs an elevated shell and a computer
# with no Omatalous on it.
#
#   1. A release whose signature file is another project's Sigstore bundle is refused by the real signature check.
#   2. A release whose archive has a changed byte is refused.
#   3. A release with a migration that fails is stopped at the copy of the database, with exit code 3.
#      In 1 to 3 the old version never stops: the same server process answers afterwards.
#   4. A release that never answers is taken back by the updater itself: the old version runs again.
#   5. A good release: the new version answers, the users and the row counts are there, a pre-update copy exists and
#      the old version is kept. NEXT carries one migration more than PAYLOAD, with a floor the old version is under.
#   6. `rollback`: the old version runs again on the database of before the update (it cannot read the new one), and
#      the database it replaced is kept as pre-rollback-*. A second rollback has nothing to go back to.
param([Parameter(Mandatory = $true)][string]$Payload, [Parameter(Mandatory = $true)][string]$Next)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$service = 'Omatalous'
$root = Join-Path $env:ProgramFiles 'Omatalous'
$dataRoot = Join-Path $env:ProgramData 'Omatalous'
$db = Join-Path $dataRoot 'data\banking.db'
$backups = Join-Path $dataRoot 'data\backups'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
$work = Join-Path ([IO.Path]::GetTempPath()) "omatalous-update-$PID"
$stubDir = Join-Path $work 'stub'
$stubPort = 18473
$stub = $null

function Say($message) { Write-Host "windows-update: $message" }
function Fail($message) {
  Write-Host "windows-update: $message"
  $logs = Join-Path $dataRoot 'logs'
  if (Test-Path $logs) { Get-ChildItem $logs -File | ForEach-Object { Write-Host "--- $($_.Name)"; Get-Content $_.FullName -Tail 40 | Write-Host } }
  $journal = Join-Path $dataRoot 'journal\state.json'
  if (Test-Path $journal) { Write-Host '--- journal'; Get-Content $journal | Write-Host }
  if (Test-Path "$work\stub.log") { Write-Host '--- release stub'; Get-Content "$work\stub.log" -Tail 20 | Write-Host }
  if ($stub) { Stop-Process -Id $stub.Id -Force -ErrorAction SilentlyContinue }
  exit 1
}

$old = (Get-Content (Join-Path $Payload 'manifest.json') -Raw | ConvertFrom-Json).version
$manifest = Get-Content (Join-Path $Next 'manifest.json') -Raw | ConvertFrom-Json
$new = $manifest.version
if ($old -eq $new) { Fail "both payloads are version $old" }
$name = "omatalous-$new-windows-x64.tar.gz"

function Port { (Get-Content (Join-Path $dataRoot 'omatalous.env') | Where-Object { $_ -match '^PORT=(\d+)$' } | ForEach-Object { $Matches[1] }) | Select-Object -First 1 }
function Health { try { return (Invoke-RestMethod -Uri "http://127.0.0.1:$(Port)/api/health" -TimeoutSec 2).ok -eq $true } catch { return $false } }
# the server's node.exe: the one process started from a version folder with the server bundle
function ServerProcess { Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*\Omatalous\versions\*dist\node.js*' } | Select-Object -First 1 }
function RunningVersion { $p = ServerProcess; if ($p -and $p.CommandLine -match 'versions\\(\d+\.\d+\.\d+)\\dist') { return $Matches[1] }; return '' }
function Journal { Get-Content (Join-Path $dataRoot 'journal\state.json') -Raw | ConvertFrom-Json }
function Counts { & node (Join-Path $repo 'tools\ci\windows-db-counts.mjs') $db | ConvertFrom-Json }
# the command line of the installed server of one version, with the service's own settings
function Invoke-App($version) {
  $dir = Join-Path $root "versions\$version"
  $env:DATA_DIR = Join-Path $dataRoot 'data'
  $env:APP_SECRET_FILE = Join-Path $dataRoot 'secrets\app_secret'
  & (Join-Path $dir 'node.exe') --disable-warning=ExperimentalWarning "--env-file=$(Join-Path $dataRoot 'omatalous.env')" (Join-Path $dir 'dist\node.js') @args
  if ($LASTEXITCODE -ne 0) { Fail "the command line of $version ($args) ended with $LASTEXITCODE" }
}
# an action of the helper of one installed version: its output and its exit code
function Invoke-Helper($version, $action) {
  $dir = Join-Path $root "versions\$version"
  $out = & (Join-Path $dir 'node.exe') (Join-Path $dir 'dist\win-helper.js') $action 2>&1 | Out-String
  Write-Host $out
  return @{ Code = $LASTEXITCODE; Out = $out }
}
function Expect($what, $run, $code, $words) {
  if ($run.Code -ne $code) { Fail "$what ended with exit code $($run.Code), not $code" }
  if ($run.Out -notmatch $words) { Fail "$what did not say '$words'" }
}

function Pack($dir, $to) {
  # plain ustar, as tools/ci/windows-payload.sh packs a release
  & $tar -czf $to --format ustar -C $dir .
  if ($LASTEXITCODE -ne 0) { Fail "tar could not pack $dir" }
}
function Digest($file) { (Get-FileHash $file -Algorithm SHA256).Hash.ToLower() }
# what the stub answers: the latest release is $new with this archive and this signature file
function Publish($archive, $signature) {
  if (Test-Path $stubDir) { Remove-Item -Recurse -Force $stubDir }
  foreach ($dir in 'releases', 'commits', "v$new") { New-Item -ItemType Directory -Force (Join-Path $stubDir $dir) | Out-Null }
  Copy-Item $archive (Join-Path $stubDir "v$new\$name")
  [IO.File]::WriteAllBytes((Join-Path $stubDir "v$new\$name.sigstore.json"), $signature)
  $files = "$name", "$name.sigstore.json" | ForEach-Object { @{ name = $_; size = (Get-Item (Join-Path $stubDir "v$new\$_")).Length; browser_download_url = "http://127.0.0.1:$stubPort/v$new/$_" } }
  [IO.File]::WriteAllText((Join-Path $stubDir 'releases\latest'), (@{ tag_name = "v$new"; draft = $false; prerelease = $false; assets = @($files) } | ConvertTo-Json -Depth 5))
  [IO.File]::WriteAllText((Join-Path $stubDir "commits\v$new"), $manifest.commit)
}
function TestSignature($file) { [Text.Encoding]::UTF8.GetBytes("{`"omatalousTestDigest`":`"$(Digest $file)`"}") }
# a copy of NEXT with something changed in it
function Variant($label) {
  $dir = Join-Path $work $label
  Copy-Item -Recurse $Next $dir
  return $dir
}

New-Item -ItemType Directory -Force $work | Out-Null

# ── the archives ──
$good = Join-Path $work "good-$name"
$probe = Join-Path $Next 'migrations\9990_ci_update_probe.sql'
# a floor the old version is under: it cannot run on a database that has this migration
[IO.File]::WriteAllText($probe, "-- migrate: compat $new`nCREATE TABLE ci_update_probe (id INTEGER PRIMARY KEY);`n")
Pack $Next $good

$brokenDir = Variant 'broken'
[IO.File]::WriteAllText((Join-Path $brokenDir 'migrations\9991_ci_broken.sql'), "-- migrate: compat $new`nINSERT INTO ci_no_such_table VALUES (1);`n")
$broken = Join-Path $work "broken-$name"
Pack $brokenDir $broken

$silentDir = Variant 'silent'
Move-Item (Join-Path $silentDir 'dist\node.js') (Join-Path $silentDir 'dist\real.js')
# its migration check works, its server never listens
[IO.File]::WriteAllText((Join-Path $silentDir 'dist\node.js'), "if (process.argv[2] === 'migrate-check') await import('./real.js'); else { console.error('this build never answers'); setInterval(() => {}, 1000); }`n")
$silent = Join-Path $work "silent-$name"
Pack $silentDir $silent

$changed = Join-Path $work "changed-$name"
$bytes = [IO.File]::ReadAllBytes($good)
$at = [int]($bytes.Length / 2)
$bytes[$at] = $bytes[$at] -bxor 0xFF
[IO.File]::WriteAllBytes($changed, $bytes)
$bytes = $null
Say "four archives of version $new, $([math]::Round((Get-Item $good).Length / 1MB, 1)) MB each"

# ── the install to update ──
& (Join-Path $Payload 'node.exe') (Join-Path $Payload 'dist\win-helper.js') install
if ($LASTEXITCODE -ne 0) { Fail "helper install ended with $LASTEXITCODE" }
Invoke-App $old user create aino --admin --name Aino | Out-Null
$env:DATA_DIR = Join-Path $dataRoot 'data'
Push-Location $repo
pnpm --filter '@banking/server' exec tsx --disable-warning=ExperimentalWarning scripts/seed-demo.ts aino
$seeded = $LASTEXITCODE
Pop-Location
if ($seeded -ne 0) { Fail "the demo household could not be loaded ($seeded)" }
$before = Counts
if ($before.transactions -lt 100) { Fail "the demo household has $($before.transactions) transactions" }
if ((Journal).current -ne $old) { Fail "the journal of a new install says $((Journal).current), not $old" }
Say "version $old installed with $($before.users) user, $($before.accounts) accounts and $($before.transactions) transactions"

$stub = Start-Process node -ArgumentList "`"$(Join-Path $repo 'tools\ci\windows-release-stub.mjs')`"", "`"$stubDir`"", $stubPort -PassThru -RedirectStandardOutput "$work\stub.log"
$until = (Get-Date).AddSeconds(30)
while (-not (Test-NetConnection 127.0.0.1 -Port $stubPort -InformationLevel Quiet -WarningAction SilentlyContinue)) {
  if ((Get-Date) -gt $until) { Fail 'the release stub did not start' }
  Start-Sleep -Milliseconds 500
}
$env:OPS_TEST = '1'
$env:OPS_T_RELEASES = "http://127.0.0.1:$stubPort"

# nothing changed: the same server process of the old version answers, and no folder of the new version is left
function Untouched($what, $process) {
  $now = ServerProcess
  if (-not $now -or $now.ProcessId -ne $process.ProcessId) { Fail "${what}: the server of version $old was stopped" }
  if (-not (Health)) { Fail "${what}: version $old does not answer" }
  if (Test-Path (Join-Path $root "versions\$new")) { Fail "${what}: a folder of version $new was left" }
  if ((Journal).current -ne $old -or (Journal).pending) { Fail "${what}: the journal changed" }
}
$server = ServerProcess

# 1: no test signature here: Sigstore's own check reads another project's bundle
$foreign = [Convert]::FromBase64String((Get-Content (Join-Path $repo 'apps\server\test\fixtures\sigstore\bundle.sigstore.json.b64') -Raw))
Publish $good $foreign
$run = Invoke-Helper $old 'check-update'
Expect 'check-update' $run 0 'Uusi versio on saatavilla'
$run = Invoke-Helper $old 'update'
Expect "an update signed by another project" $run 1 'Uuden version allekirjoitus ei kelpaa'
if ($run.Out -notmatch 'the signature is refused') { Fail 'the refusal did not come from the signature check' }
Untouched 'an update signed by another project' $server
Say "a release with another project's signature is refused by Sigstore's check, version $old never stopped"

# 2
$env:OPS_T_SIGNATURE = 'digest'
Publish $changed (TestSignature $good)
$run = Invoke-Helper $old 'update'
Expect 'an update with a changed byte' $run 1 'Uuden version allekirjoitus ei kelpaa'
Untouched 'an update with a changed byte' $server
Say "an archive with one changed byte is refused, version $old never stopped"

# 3
Publish $broken (TestSignature $broken)
$run = Invoke-Helper $old 'update'
Expect 'an update with a failing migration' $run 3 'tietokantamuutokset ep'
Untouched 'an update with a failing migration' $server
$copies = @(Get-ChildItem $backups -Filter 'pre-update-*.db')
if ($copies.Count -lt 1) { Fail 'no pre-update copy was taken before the migration check' }
Say "a migration that fails on the copy ends with exit code 3, version $old never stopped"

# 4
$env:OPS_T_WAIT = '30'
Publish $silent (TestSignature $silent)
$started = Get-Date
$run = Invoke-Helper $old 'update'
Expect 'an update to a version that never answers' $run 1 'Edellinen versio palautettiin'
$env:OPS_T_WAIT = $null
if (-not (Health)) { Fail "after the update was taken back version $old does not answer" }
if ((RunningVersion) -ne $old) { Fail "after the update was taken back the server runs '$(RunningVersion)'" }
if ((Journal).current -ne $old -or (Journal).pending) { Fail 'after the update was taken back the journal does not say the old version' }
$users = Invoke-App $old user list | Out-String
if ($users -notmatch '(?m)^aino\s+admin') { Fail "the user is gone after the update was taken back: $users" }
Say "a version that never answers was taken back in $([int]((Get-Date) - $started).TotalSeconds) s, version $old answers again"

# 5
Publish $good (TestSignature $good)
$started = Get-Date
$run = Invoke-Helper $old 'update'
Expect 'the update' $run 0 "$([regex]::Escape($old)) .+ $([regex]::Escape($new))\."
$seconds = [int]((Get-Date) - $started).TotalSeconds
if (-not (Health)) { Fail "version $new does not answer after the update" }
if ((RunningVersion) -ne $new) { Fail "after the update the server runs '$(RunningVersion)', not $new" }
$journal = Journal
if ($journal.current -ne $new -or $journal.previous.version -ne $old -or $journal.pending) { Fail 'the journal does not say the new version with the old one to go back to' }
if (-not (Test-Path $journal.previous.copy)) { Fail "the copy the journal names is not there: $($journal.previous.copy)" }
if (-not (Test-Path (Join-Path $root "versions\$old\node.exe"))) { Fail "the folder of version $old was not kept" }
$users = Invoke-App $new user list | Out-String
if ($users -notmatch '(?m)^aino\s+admin') { Fail "the user is gone after the update: $users" }
$after = Counts
foreach ($table in $before.PSObject.Properties.Name) {
  # the app's own tables of state (settings, sessions) change while it runs; the migration check compared every table on the copy
  if ($null -eq $after.$table) { Fail "table $table is gone after the update" }
}
foreach ($table in 'users', 'accounts', 'transactions') {
  if ($after.$table -ne $before.$table) { Fail "table $table had $($before.$table) rows before the update and has $($after.$table)" }
}
if ($null -eq $after.ci_update_probe) { Fail 'the migration of the new version was not applied' }
$run = Invoke-Helper $new 'check-update'
Expect 'check-update after the update' $run 0 'Uusin versio on k'
Say "updated $old -> $new in $seconds s: the new version answers, $($after.users) user and $($after.transactions) transactions are there, the copy is $(Split-Path $journal.previous.copy -Leaf)"

# 6
Invoke-App $new user create uusi --name Uusi | Out-Null
$started = Get-Date
$run = Invoke-Helper $new 'rollback'
Expect 'the rollback' $run 0 "Edellinen versio palautettu: $([regex]::Escape($old))"
if (-not (Health)) { Fail "version $old does not answer after the rollback" }
if ((RunningVersion) -ne $old) { Fail "after the rollback the server runs '$(RunningVersion)', not $old" }
$users = Invoke-App $old user list | Out-String
if ($users -notmatch '(?m)^aino\s+admin') { Fail "the user of before the update is gone after the rollback: $users" }
if ($users -match '(?m)^uusi\s') { Fail 'the database of after the update is still in use after the rollback' }
$aside = @(Get-ChildItem $backups -Filter 'pre-rollback-*.db')
if ($aside.Count -ne 1) { Fail "the database the rollback replaced was not kept: $($aside.Count) pre-rollback copies" }
$back = Counts
foreach ($table in 'users', 'accounts', 'transactions') {
  if ($back.$table -ne $before.$table) { Fail "table $table had $($before.$table) rows before the update and has $($back.$table) after the rollback" }
}
if ($null -ne $back.ci_update_probe) { Fail 'the database after the rollback still has the migration of the new version' }
$journal = Journal
if ($journal.current -ne $old -or $journal.previous) { Fail 'the journal after the rollback does not say the old version alone' }
$run = Invoke-Helper $old 'rollback'
Expect 'a second rollback' $run 1 'Edellist.+ versiota ei ole tallessa'
Say "rolled back to $old in $([int]((Get-Date) - $started).TotalSeconds) s on the database of before the update; the replaced one is $($aside[0].Name)"

Stop-Process -Id $stub.Id -Force -ErrorAction SilentlyContinue
$env:OPS_TEST = $null
& (Join-Path $root "versions\$old\node.exe") (Join-Path $root "versions\$old\dist\win-helper.js") uninstall --purge
if ($LASTEXITCODE -ne 0) { Fail "helper uninstall --purge ended with $LASTEXITCODE" }
Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
exit 0
