import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = path.join(rootDir, "scripts", "run-admin-migration.mjs");

function run(args) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
    },
  });
}

test("dry run explicitly reports that no migration was applied", () => {
  const result = run(["--dry-run"]);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /NOT APPLIED/);
  assert.match(result.stdout, /No database URL was read/);
});

test("apply mode refuses to execute archived legacy SQL", () => {
  const result = run(["--apply"]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /NOT APPLIED/);
  assert.match(result.stderr, /refusing to execute an archived legacy migration/i);
});

test("default invocation does not report a false success", () => {
  const result = run([]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /NOT APPLIED/);
});
