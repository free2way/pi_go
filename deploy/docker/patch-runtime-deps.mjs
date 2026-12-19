import assert from "node:assert/strict";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = process.argv[2];
assert.ok(root, "Global module directory is required");
const replacements = [
  ["@earendil-works/pi-coding-agent", "cross-spawn", "7.0.6", "7.1.1"],
  ["@earendil-works/pi-coding-agent", "minimatch", "11.0.3", "11.0.19"],
  ["npm", "tar", "7.5.22", "8.1.10"],
];
const json = async file => JSON.parse(await readFile(file, "utf8"));
// Validate every upstream and replacement package before making any changes.
for (const [owner, name, before, after] of replacements) {
  assert.equal((await json(path.join(root, owner, "node_modules", name, "package.json"))).version, before);
  assert.equal((await json(path.join(root, name, "package.json"))).version, after);
}
for (const [owner, name, , after] of replacements) {
  const target = path.join(root, owner, "node_modules", name);
  await rm(target, { recursive: true });
  await cp(path.join(root, name), target, { recursive: true });
  const manifest = path.join(root, owner, "package.json"), pkg = await json(manifest);
  pkg.dependencies[name] = after;
  await writeFile(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
}
const npmRoot = path.join(root, "npm");
const scripts = path.dirname(fileURLToPath(import.meta.url));
await cp(path.join(scripts, "npm-tar-compat.cjs"), path.join(npmRoot, "node_modules/tar/npm-compat.cjs"));
const tarManifest = path.join(npmRoot, "node_modules/tar/package.json"), tarPackage = await json(tarManifest);
tarPackage.exports["./npm-compat"] = "./npm-compat.cjs";
await writeFile(tarManifest, `${JSON.stringify(tarPackage, null, 2)}\n`);
for (const relative of ["pacote/lib/dir.js", "pacote/lib/fetcher.js", "libnpmdiff/lib/tarball.js", "node-gyp/lib/install.js"]) {
  const file = path.join(npmRoot, "node_modules", relative), source = await readFile(file, "utf8");
  assert.equal(source.split("require('tar')").length, 2);
  await writeFile(file, source.replace("require('tar')", "require('tar/npm-compat')"));
}
await cp(path.join(scripts, "npm-untar.cjs"), path.join(npmRoot, "node_modules/libnpmdiff/lib/untar.js"));
const replaceOnce = (source, from, to) => {
  assert.equal(source.split(from).length, 2, "Unexpected npm tar caller");
  return source.replace(from, to);
};
const contentsFile = path.join(npmRoot, "lib/utils/tar.js");
let contents = await readFile(contentsFile, "utf8");
contents = replaceOnce(contents, "const stream = tar.t({", "await tar.t({ input: tarball,");
contents = replaceOnce(contents, "onentry (entry)", "onEntry (entry)");
contents = replaceOnce(contents, "  stream.end(tarball)", "");
await writeFile(contentsFile, contents);
const stageFile = path.join(npmRoot, "lib/commands/stage/download.js");
const stage = await readFile(stageFile, "utf8"), start = stage.indexOf("    let manifestJson\n");
const end = stage.indexOf("    if (!manifestJson)", start);
assert.ok(start >= 0 && end > start, "Unexpected npm staged archive reader");
await writeFile(stageFile, stage.slice(0, start) + `    let manifestJson
    for await (const entry of tar.entries(tarballData)) {
      if (entry.path === 'package/package.json') manifestJson = JSON.parse(await entry.text())
    }
` + stage.slice(end));
const requirePi = createRequire(path.join(root, "@earendil-works/pi-coding-agent/package.json"));
const child = requirePi("cross-spawn").sync(process.execPath, ["-e", "process.exit(7)"]);
assert.equal(child.status, 7);
assert.equal(requirePi("minimatch").minimatch("src/fixture.ts", "src/*.ts"), true);
const result = spawnSync(process.execPath, [path.join(root, "npm/bin/npm-cli.js"), "--version"], { encoding: "utf8" });
assert.equal(result.status, 0);
assert.equal(result.stdout.trim(), "12.2.3");
