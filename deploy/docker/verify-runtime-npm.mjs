import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createRequire } from "node:module";
import path from "node:path";

const [npmRoot, fixture] = process.argv.slice(2);
const require = createRequire(path.join(npmRoot, "package.json"));
const tar = require("tar/npm-compat");
const archive = path.join(fixture, "fixture-1.0.0.tgz");
const fileTarget = path.join(fixture, "extract-file"), streamTarget = path.join(fixture, "extract-stream");
await mkdir(fileTarget); await mkdir(streamTarget);
await tar.extract({ file: archive, cwd: fileTarget, strip: 1, strict: true });
await pipeline(createReadStream(archive), tar.extract({ cwd: streamTarget, strip: 1, strict: true }));
for (const target of [fileTarget, streamTarget, path.join(fixture, "install/node_modules/fixture")]) {
  assert.equal(JSON.parse(await readFile(path.join(target, "package.json"), "utf8")).name, "fixture");
}
const unpack = require("libnpmdiff/lib/untar.js");
const { files, refs } = await unpack([{ item: await readFile(archive), prefix: "a/" }]);
assert.ok(files.has("package.json"));
assert.equal(JSON.parse(refs.get("a/package.json").content).name, "fixture");
await assert.rejects(pipeline(createReadStream(path.join(fixture, "package/package.json")),
  tar.extract({ cwd: streamTarget, strict: true })));
console.log("PASS npm pack/install/ci, file and stream extraction, diff reader and invalid archive rejection");
