// node tools/ci/windows-release-stub.mjs FOLDER PORT
// A release source on this computer for the test of the Windows updater (tools/ci/windows-update.ps1): it answers
// every GET with the file of that path under FOLDER, and 404 for anything else. The test writes
// FOLDER/releases/latest (GitHub's answer about the latest release), FOLDER/commits/<tag> (the revision of the tag) and
// the files of the release. It listens on 127.0.0.1 only. The helper asks it only with OPS_TEST=1.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve, sep } from "node:path";

const [folder, port] = process.argv.slice(2);
if (!folder || !/^\d{2,5}$/.test(port ?? "")) {
  console.error("usage: windows-release-stub.mjs FOLDER PORT");
  process.exit(2);
}
const root = resolve(folder);

createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
  const file = resolve(join(root, path));
  let size = -1;
  // only a plain name under the folder
  if (req.method === "GET" && /^(\/[A-Za-z0-9._-]+)+$/.test(path) && !path.includes("..") && file.startsWith(root + sep)) {
    try {
      const stat = statSync(file);
      if (stat.isFile()) size = stat.size;
    } catch {
      // 404
    }
  }
  console.log(`${req.method} ${path} ${size < 0 ? 404 : 200}`);
  if (size < 0) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "Content-Length": size });
  createReadStream(file).pipe(res);
}).listen(Number(port), "127.0.0.1", () => console.log(`release stub: ${root} on http://127.0.0.1:${port}`));
