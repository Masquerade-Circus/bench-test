import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const tag = "current";
const suiteName = "parser";
const benchmarkName = "parse";

// Feed fixed measurements at the reporter boundary, after the timing loop.
const runReporter = `
  const { createRequire } = require("node:module");
  const load = createRequire(process.argv[1]);
  const { program } = load("commander");
  const Reporter = load("./lib/reporters/spec");
  const Repository = load("./lib/repositories/file");
  const [tag, suiteName, benchmarkName, hz, ...flags] = process.argv.slice(2);
  program.parse(["--tag", tag, ...flags], { from: "user" });

  const benchmark = { name: benchmarkName, hz: Number(hz), meanTime: 1000 / Number(hz), totalTime: 1 };
  const suite = { name: suiteName, benchmarks: [benchmark], totalTime: 1 };
  const reporter = new Reporter(new Repository());
  (async () => {
    await reporter.onStart([suite]);
    await reporter.onCompleteBenchmark({ suite, benchmark, afterEachCallbacks: [] });
    await reporter.onComplete([suite]);
  })().catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
`;

function compareMeasurement({
  hz,
  history,
  flags = [],
}: {
  hz: number;
  history: { tag: string; hz: number }[];
  flags?: string[];
}) {
  const tmp = join(root, "tmp");
  mkdirSync(tmp, { recursive: true });
  const cwd = mkdtempSync(join(tmp, "comparison-"));
  try {
    mkdirSync(join(cwd, "bench"));
    writeFileSync(join(cwd, "package.json"), '{"private":true}');
    writeFileSync(
      join(cwd, "bench", ".buffalo-test.json"),
      JSON.stringify(
        history.map(({ tag, hz }) => ({
          tag,
          suites: { [suiteName]: { [benchmarkName]: { hz, meanTime: 1000 / hz } } },
        })),
      ),
    );
    const result = spawnSync(
      "node",
      ["-e", runReporter, "--", join(root, "package.json"), tag, suiteName, benchmarkName, String(hz), ...flags],
      { cwd, encoding: "utf8", timeout: 4_000 },
    );
    if (result.error) {
      throw result.error;
    }
    const output = `${result.stdout}\n${result.stderr}`;
    expect(result.signal, output).toBeNull();
    return { status: result.status, output };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test.each([
  { label: "above the margin", hz: 970, baseline: 1000, flags: [], status: 1 },
  { label: "exactly at the margin", hz: 975, baseline: 1000, flags: [], status: 1 },
  { label: "below the margin", hz: 976, baseline: 1000, flags: [], status: 0 },
  { label: "without history", hz: 970, baseline: null, flags: [], status: 0 },
  { label: "with --enable-regressions", hz: 970, baseline: 1000, flags: ["--enable-regressions"], status: 0 },
])("regression comparison: $label", ({ hz, baseline, flags, status }) => {
  const result = compareMeasurement({ hz, flags, history: baseline === null ? [] : [{ tag, hz: baseline }] });
  expect(result.status, result.output).toBe(status);
});

test.each([
  { label: "does not mask a regression", foreignHz: 970, sameTagHz: 1000, status: 1 },
  { label: "does not manufacture a regression", foreignHz: 1000, sameTagHz: 970, status: 0 },
])("reference comparison: a newer run with another tag $label", ({ foreignHz, sameTagHz, status }) => {
  const result = compareMeasurement({
    hz: 970,
    history: [{ tag: "other", hz: foreignHz }, { tag, hz: sameTagHz }],
  });
  expect(result.status, result.output).toBe(status);
});
