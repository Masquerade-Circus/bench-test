const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const root = path.resolve(path.dirname(module.filename), "..");
const cli = path.join(root, "bin", "cli.js");

test("--tag date retains only the latest run for the current UTC date", (t) => {
  const tmp = path.join(root, "tmp");
  mkdirSync(tmp, { recursive: true });
  const cwd = mkdtempSync(path.join(tmp, "daily-tag-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  mkdirSync(path.join(cwd, "bench"));
  writeFileSync(path.join(cwd, "package.json"), '{"private":true,"version":"1.0.0"}');
  const history = path.join(cwd, "bench", ".buffalo-test.json");
  const fixture = path.join(cwd, "bench", "fixture.js");
  const library = JSON.stringify(path.join(root, "lib"));

  function runCli(suiteName) {
    // Suite names identify the two runs without relying on benchmark timing.
    writeFileSync(fixture, `require(${library}).suite(${JSON.stringify(suiteName)}, () => {});\n`);
    const result = spawnSync(process.execPath, [cli, "--tag", "date"], { cwd, encoding: "utf8", timeout: 10_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(readFileSync(history, "utf8"));
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const start = new Date();
    const today = start.toISOString().slice(0, 10);
    const previousTimestamp = new Date(start.getTime() - 86_400_000).toISOString();
    const yesterday = previousTimestamp.slice(0, 10);
    writeFileSync(history, JSON.stringify([{ tag: yesterday, timestamp: previousTimestamp, suites: {} }]));

    const first = runCli("first run");
    const second = runCli("second run");
    if (today !== new Date().toISOString().slice(0, 10)) {
      continue;
    }

    assert.equal(second.length, 2, "one entry per UTC date");
    const currentRuns = second.filter((run) => run.tag === today);
    assert.equal(currentRuns.length, 1, `exactly one entry for ${today}`);
    assert.ok(Object.hasOwn(currentRuns[0].suites, "second run"));
    assert.ok(!Object.hasOwn(currentRuns[0].suites, "first run"));
    assert.ok(first.some((run) => run.tag === today && Object.hasOwn(run.suites, "first run")));
    assert.equal(second.find((run) => run.tag === yesterday)?.timestamp, previousTimestamp);
    return;
  }

  assert.fail("Could not run both CLI invocations within one UTC date");
});
