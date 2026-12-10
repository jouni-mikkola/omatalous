# tools/windows/installer.ps1 PAYLOAD OUT
# Builds the Windows installer from an assembled payload folder (tools/windows/payload.mjs) with Inno Setup, which is
# fetched by the pinned address and SHA-256 of pins.json and unpacked into a temporary folder of its own. Windows only.
# Prints the path, size and SHA-256 of the installer it wrote into OUT.
param([Parameter(Mandatory = $true)][string]$Payload, [Parameter(Mandatory = $true)][string]$Out)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Fail($message) { Write-Host "installer: $message"; exit 1 }

$pin = (Get-Content (Join-Path $PSScriptRoot 'pins.json') -Raw | ConvertFrom-Json).innosetup
$temp = [IO.Path]::GetTempPath()
$tool = Join-Path $temp "omatalous-innosetup-$($pin.version)"
$iscc = Join-Path $tool 'ISCC.exe'
if (-not (Test-Path $iscc)) {
  if (-not $pin.url.StartsWith('https://')) { Fail 'the pin of Inno Setup is not an https address' }
  $setup = Join-Path $temp "innosetup-$($pin.version)-setup.exe"
  Invoke-WebRequest -Uri $pin.url -OutFile $setup
  $got = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
  if ($got -ne $pin.sha256) { Remove-Item $setup; Fail "the download of Inno Setup has SHA-256 $got, the pin says $($pin.sha256)" }
  $run = Start-Process $setup -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', '/NOICONS', "/DIR=`"$tool`"" -Wait -PassThru
  if ($run.ExitCode -ne 0 -or -not (Test-Path $iscc)) { Fail "Inno Setup did not unpack (exit code $($run.ExitCode))" }
}

$Payload = (Resolve-Path $Payload).Path
$version = (Get-Content (Join-Path $Payload 'manifest.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { Fail "the payload's version is '$version'" }
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
# the project's address is written once, in project.json
$project = Get-Content (Join-Path $PSScriptRoot '..\..\project.json') -Raw | ConvertFrom-Json
& $iscc /Q "/DPayload=$Payload" "/DVersion=$version" "/DUrl=https://github.com/$($project.owner)/$($project.repo)" "/DOut=$Out" (Join-Path $PSScriptRoot 'omatalous.iss')
if ($LASTEXITCODE -ne 0) { Fail "the Inno Setup compiler ended with $LASTEXITCODE" }
$file = Join-Path $Out "omatalous-$version-windows-x64-setup.exe"
if (-not (Test-Path $file)) { Fail "no $file after the build" }
$size = [math]::Round((Get-Item $file).Length / 1MB, 1)
Write-Host "installer: $file, $size MB, SHA-256 $((Get-FileHash $file -Algorithm SHA256).Hash.ToLower())"
