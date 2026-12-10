# tools/ci/windows-ctrl-c.ps1 PID
# Sends Ctrl+C to the console of process PID, the way a service wrapper stops the server on Windows. Node turns it into
# SIGINT. The caller runs this in a process of its own: it leaves its console to join the other one.
param([Parameter(Mandatory = $true)][int]$TargetPid)
$ErrorActionPreference = 'Stop'

Add-Type -Namespace Win -Name Console -MemberDefinition @'
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool FreeConsole();
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool AttachConsole(uint pid);
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool GenerateConsoleCtrlEvent(uint ev, uint group);
'@

[Win.Console]::FreeConsole() | Out-Null
if (-not [Win.Console]::AttachConsole([uint32]$TargetPid)) { exit 3 }
# this process ignores the event it sends to the whole console
[Win.Console]::SetConsoleCtrlHandler([IntPtr]::Zero, $true) | Out-Null
if (-not [Win.Console]::GenerateConsoleCtrlEvent(0, 0)) { exit 4 }
Start-Sleep -Milliseconds 500
exit 0
