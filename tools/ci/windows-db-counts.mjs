// node tools/ci/windows-db-counts.mjs DATABASE
// Prints one JSON object: the row count of every table of the database, read without writing. The test of the Windows
// updater (tools/ci/windows-update.ps1) compares the counts from before an update with those after it.
import { DatabaseSync } from "node:sqlite";

const [file] = process.argv.slice(2);
if (!file) {
  console.error("usage: windows-db-counts.mjs DATABASE");
  process.exit(2);
}
const db = new DatabaseSync(file, { readOnly: true });
const counts = {};
for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
  counts[name] = db.prepare(`SELECT count(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n;
}
db.close();
console.log(JSON.stringify(counts));
