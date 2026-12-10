section: For developers
- The Windows service check in CI judges a stop with the maintenance task off, picks the server by the service that started it, and removes its install when it fails, so one failed step no longer fails the installer and updater steps after it.
