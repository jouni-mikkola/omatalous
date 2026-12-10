section: Maintenance
- Windows: the helper updates an install to the latest release after it has checked the release's signature, a copy of the database and the new version's migrations on that copy. A version that does not answer is taken back by itself, and `rollback` returns to the version before the update.
