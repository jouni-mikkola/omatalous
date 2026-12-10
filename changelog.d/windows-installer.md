section: Maintenance
- A Windows installer (`tools/windows/installer.ps1`): one file that installs the service and its shortcuts.
- The installer can let the home network in: the app listens on every address and the firewall gets one rule.
- Uninstalling on Windows keeps the household's data; `/PURGE` or a yes to the question removes it too.
