# tools/ci/windows-release.ps1 ARCHIVE OUT
# The Windows leg of a release, a candidate and a rehearsal. ARCHIVE is omatalous-X.Y.Z-windows-x64.tar.gz as
# tools/ci/windows-payload.sh made it from the tested image. This unpacks it, checks that it is the version and the
# commit of this run (VERSION and GITHUB_SHA, when set), builds the installer from it (tools/windows/installer.ps1) and
# runs the installer through install, shortcuts, setup link, uninstall, reinstall and purge
# (tools/ci/windows-installer.ps1). When all of it passed, OUT holds the two files a release publishes: the archive,
# byte for byte as it came, and the installer. Needs an elevated shell and a computer with no Omatalous on it.
param([Parameter(Mandatory = $true)][string]$Archive, [Parameter(Mandatory = $true)][string]$Out)
$ErrorActionPreference = 'Stop'

function Fail($message) { Write-Host "windows-release: $message"; exit 1 }

$Archive = (Resolve-Path $Archive).Path
$name = Split-Path $Archive -Leaf
if ($name -notmatch '^omatalous-(\d+\.\d+\.\d+)-windows-x64\.tar\.gz$') { Fail "the archive is named $name" }
$version = $Matches[1]
$work = Join-Path ([IO.Path]::GetTempPath()) "omatalous-release-$PID"
$payload = Join-Path $work 'payload'
New-Item -ItemType Directory -Force $payload | Out-Null
# the tar of Windows itself, by its full path: another tar earlier on the path reads C: as a host name
& (Join-Path $env:SystemRoot 'System32\tar.exe') -xzf $Archive -C $payload
if ($LASTEXITCODE -ne 0) { Fail "tar could not unpack $name" }

$manifest = Get-Content (Join-Path $payload 'manifest.json') -Raw | ConvertFrom-Json
if ($manifest.version -ne $version) { Fail "the archive $name holds version $($manifest.version)" }
if ($env:VERSION -and $env:VERSION -ne $version) { Fail "this run is of version $($env:VERSION), the archive of $version" }
if ($env:GITHUB_SHA -and $manifest.commit -ne $env:GITHUB_SHA) { Fail "this run is on commit $($env:GITHUB_SHA), the archive of $($manifest.commit)" }
foreach ($part in 'node.exe', 'dist\node.js', 'dist\win-helper.js', 'service\omatalous-service.exe', 'public\index.html', 'omatalous.ico') {
  if (-not (Test-Path (Join-Path $payload $part))) { Fail "the archive has no $part" }
}
# the server of the archive says the same version
$said = & (Join-Path $payload 'node.exe') --disable-warning=ExperimentalWarning (Join-Path $payload 'dist\node.js') version | Out-String
if ($said -notmatch [regex]::Escape($version)) { Fail "the server of the archive says '$($said.Trim())', not $version" }

$built = Join-Path $work 'installer'
& (Join-Path $PSScriptRoot '..\windows\installer.ps1') $payload $built
if ($LASTEXITCODE -ne 0) { Fail 'the installer was not built' }
$setup = Join-Path $built "omatalous-$version-windows-x64-setup.exe"
& (Join-Path $PSScriptRoot 'windows-installer.ps1') $setup
if ($LASTEXITCODE -ne 0) { Fail 'the installer did not pass its check' }

New-Item -ItemType Directory -Force $Out | Out-Null
Copy-Item $Archive, $setup -Destination $Out
foreach ($file in Get-ChildItem $Out -File) {
  Write-Host "windows-release: $($file.Name), $([math]::Round($file.Length / 1MB, 1)) MB, SHA-256 $((Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower())"
}
exit 0
