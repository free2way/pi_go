import assert from "node:assert/strict";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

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
const requirePi = createRequire(path.join(root, "@earendil-works/pi-coding-agent/package.json"));
const child = requirePi("cross-spawn").sync(process.execPath, ["-e", "process.exit(7)"]);
assert.equal(child.status, 7);
assert.equal(requirePi("minimatch").minimatch("src/fixture.ts", "src/*.ts"), true);
const result = spawnSync(process.execPath, [path.join(root, "npm/bin/npm-cli.js"), "--version"], { encoding: "utf8" });
assert.equal(result.status, 0);
assert.equal(result.stdout.trim(), "12.2.3");
