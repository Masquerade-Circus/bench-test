import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const cli = join(root, "bin", "cli.js");
const seed = JSON.stringify([{ tag: "previous", timestamp: "2025-01-01T00:00:00.000Z", suites: {} }]);
const runnable = `
  before(() => console.log("active-hook-ran"));
  benchmark("measured case", () => 42);
`;

function runCli({ source, flags = [] }: { source: string; flags?: string[] }) {
  const tmp = join(root, "tmp");
  mkdirSync(tmp, { recursive: true });
  const cwd = mkdtempSync(join(tmp, "roadmap-"));
  try {
    const bench = join(cwd, "bench");
    mkdirSync(bench);
    const history = join(bench, ".buffalo-test.json");
    writeFileSync(history, seed);
    writeFileSync(join(cwd, "package.json"), '{"private":true,"version":"1.0.0"}');
    writeFileSync(
      join(bench, "fixture.js"),
      `const { suite, compare, benchmark, before, after, beforeEach, afterEach, beforeCycle, afterCycle } = require(${JSON.stringify(join(root, "lib"))});\n${source}`,
    );

    const result = spawnSync(
      "node",
      [cli, "--tag", "version", "--max-time", "0.01", "--min-samples", "1", ...flags],
      { cwd, encoding: "utf8", timeout: 10_000 },
    );
    if (result.error) {
      throw result.error;
    }
    const output = `${result.stdout}\n${result.stderr}`;
    expect(result.signal, output).toBeNull();
    return { status: result.status, output, history: readFileSync(history, "utf8") };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test.each(["suite", "compare"])("roadmap: --forbid-only rejects %s.only before execution", (kind) => {
  const result = runCli({
    flags: ["--forbid-only"],
    source: `${kind}.only("focused group", () => { ${runnable} });`,
  });
  expect(result.status, result.output).not.toBe(0);
  expect(result.output).toMatch(/\bonly\b/i);
  expect(result.output).toContain("focused group");
  expect(result.output).not.toContain("active-hook-ran");
  expect(result.history).toBe(seed);
}, 15_000);

test.each(["selected", "excluded by .only"])("roadmap: --forbid-pending rejects a benchmark without a callback before execution (%s)", (selection) => {
  const result = runCli({
    flags: ["--forbid-pending"],
    source: `
      suite("mixed group", () => { ${runnable} benchmark("deferred measurement"); });
      ${selection === "selected" ? "" : `suite.only("focused group", () => { ${runnable} });`}
    `,
  });
  expect(result.status, result.output).not.toBe(0);
  expect(result.output).toMatch(/\bpending\b/i);
  expect(result.output).toContain("deferred measurement");
  expect(result.output).not.toContain("active-hook-ran");
  expect(result.history).toBe(seed);
}, 15_000);

test("roadmap: a pending-only comparison is reported without running its hooks", () => {
  const result = runCli({
    source: `compare("deferred comparison", () => {
      before(() => console.log("pending-group-hook-ran"));
      benchmark("deferred measurement");
    });`,
  });
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain("deferred comparison");
  expect(result.output).toContain("deferred measurement");
  expect(result.output).toMatch(/\bpending\b/i);
  expect(result.output).not.toContain("pending-group-hook-ran");
}, 15_000);

test.each(["before", "after", "beforeEach", "afterEach", "beforeCycle", "afterCycle"])(
  "roadmap: a failing %s hook reports its description",
  (hook) => {
    const result = runCli({
      source: `suite("hook group", () => {
        ${hook}("prepare the isolated dataset", async () => {
          throw new Error("synthetic hook failure");
        });
        benchmark("measured case", () => 42);
      });`,
    });
    expect(result.status, result.output).not.toBe(0);
    expect(result.output).toContain("synthetic hook failure");
    expect(result.output).toContain("prepare the isolated dataset");
  },
  15_000,
);

test.each(["suite", "compare"])("roadmap: a pending benchmark is reported without recording measurements (%s)", (kind) => {
  const result = runCli({
    source: `${kind}("mixed group", () => { ${runnable} benchmark("deferred measurement"); });`,
  });
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain("deferred measurement");
  expect(result.output).toMatch(/\bpending\b/i);
  expect(result.output).toContain("active-hook-ran");
  const runs = JSON.parse(result.history);
  const measurements = runs.find((run: { tag: string }) => run.tag === "1.0.0")?.suites["mixed group"];
  expect(measurements?.["measured case"]?.hz).toBeGreaterThan(0);
  expect(Object.hasOwn(measurements, "deferred measurement")).toBe(false);
  expect(result.output).not.toMatch(/\bfastest\b/i);
}, 15_000);

test("roadmap: without --forbid-only a focused group still runs selectively", () => {
  const result = runCli({
    source: `
      suite("ordinary group", () => {
        before(() => console.log("ordinary-hook-ran"));
        benchmark("ordinary case", () => 42);
      });
      suite.only("focused group", () => { ${runnable} });
    `,
  });
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain("active-hook-ran");
  expect(result.output).not.toContain("ordinary-hook-ran");
}, 15_000);

test("roadmap: strict flags preserve suite.skip", () => {
  const result = runCli({
    flags: ["--forbid-only", "--forbid-pending"],
    source: `
      suite.skip("skipped group", () => {
        before(() => console.log("skipped-hook-ran"));
        benchmark("skipped case", () => 42);
      });
      suite("active group", () => { ${runnable} });
    `,
  });
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain("active-hook-ran");
  expect(result.output).not.toContain("skipped-hook-ran");
}, 15_000);

test("roadmap: strict flags accept ordinary benchmarks", () => {
  const result = runCli({
    flags: ["--forbid-only", "--forbid-pending"],
    source: `suite("active group", () => { ${runnable} });`,
  });
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain("active-hook-ran");
}, 15_000);

test.each([true, false])("comparison headline with a failing candidate: %s", (fails) => {
  const result = runCli({
    source: `compare("mixed rates", () => {
      benchmark("first", () => 42);
      benchmark("second", () => { ${fails ? 'throw new Error("synthetic candidate failure");' : "return 43;"} });
    });`,
  });
  expect(result.status, result.output).toBe(fails ? 1 : 0);
  if (fails) {
    expect(result.output).toContain("synthetic candidate failure");
    expect(result.output).not.toContain("was fastest by");
  } else {
    expect(result.output).toContain("was fastest by");
    expect(result.output).not.toContain("Infinity");
  }
}, 15_000);
