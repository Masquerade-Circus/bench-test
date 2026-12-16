const { program } = require("commander");
const { Benchmark } = require("buffalo-bench");
const fastGlob = require("fast-glob");
const path = require("path");

const { version, description } = require("../package.json");

program
  .version(version, "-v, --version", "Output the version number")
  .name("buffalo-test")
  .description(description)
  .arguments("[dirs...]")
  .helpOption("-h, --help", "Display help for command");

program.option("-r, --reporter <spec>", "Reporter to use", "spec");
const reporters = require("./reporters");

program.option("-R, --repository <repository>", "Repository to use", "file");
const repositories = require("./repositories");

program.option("--require [files...]", "Require files before tests");
program.option("--forbid-only", "Fail if a suite or comparison uses .only()");
program.option("--forbid-pending", "Fail if a benchmark is declared without a callback");

program.option("--max-time <seconds>", "The maximum time a benchmark is allowed to run before finishing (secs)");
program.option("--min-samples <seconds>", "The minimum sample size required to perform statistical analysis");

let availableReporters = Object.keys(reporters)
  .map((key) => ` - ${key}`)
  .join("\n");

let availableRepositories = Object.keys(repositories)
  .map((key) => ` - ${key}`)
  .join("\n");

program.on("--help", () => {
  console.log(`
Available reporters:
${availableReporters}

Available repositories:
${availableRepositories}
`);
});

let compare;
let suite;
let benchmark;
let before;
let after;
let beforeEach;
let afterEach;
let beforeCycle;
let afterCycle;

const suites = [];
const skip = [];
const only = [];
let nextSuiteIndex = 0;

let options = program.opts();

const repository = new repositories[options.repository]();
const reporter = new reporters[options.reporter](repository);

async function runNext() {
  let currentSuite = suites[nextSuiteIndex];
  nextSuiteIndex += 1;

  if (!currentSuite) {
    await reporter.onComplete(suites);
    if (reporter.errorCount) {
      process.exit(1);
    }

    process.exit(0);
  }

  if ((only.length && only.indexOf(currentSuite.name) === -1) || (skip.length && skip.indexOf(currentSuite.name) > -1)) {
    return runNext();
  }

  if (currentSuite.benchmarks.length) {
    await currentSuite.run();
  } else if (currentSuite.pendingBenchmarks.length) {
    reporter.onPendingSuite(currentSuite);
  }
  runNext();
}

function hookRegistrar(callbacks) {
  return (descriptionOrCallback, callback) => {
    if (typeof descriptionOrCallback === "function") {
      if (!callbacks.has(descriptionOrCallback)) {
        callbacks.set(descriptionOrCallback, "");
      }
    } else {
      callbacks.set(callback, descriptionOrCallback);
    }
  };
}

function addSuite({ name, fn, isComparison }) {
  let suite;
  const beforeCallbacks = new Map();
  const afterCallbacks = new Map();
  const beforeEachCallbacks = new Map();
  const afterEachCallbacks = new Map();
  const beforeCycleCallbacks = new Map();
  const afterCycleCallbacks = new Map();

  before = hookRegistrar(beforeCallbacks);
  after = hookRegistrar(afterCallbacks);
  beforeEach = hookRegistrar(beforeEachCallbacks);
  afterEach = hookRegistrar(afterEachCallbacks);
  beforeCycle = hookRegistrar(beforeCycleCallbacks);
  afterCycle = hookRegistrar(afterCycleCallbacks);

  suite = new Benchmark.Suite(name, {
    before: async () => reporter.onStartSuite({ suite, beforeCallbacks }),
    after: async () => reporter.onCompleteSuite({ suite, afterCallbacks }),
    beforeEach: async (benchmark) => reporter.onStartBenchmark({ suite, benchmark, beforeEachCallbacks }),
    afterEach: async (benchmark) => reporter.onCompleteBenchmark({ suite, benchmark, afterEachCallbacks }),
    onError(e) {
      console.log(e);
    },
    maxTime: options.maxTime || 5,
    minSamples: options.minSamples || 1,
  });
  suite.isComparison = isComparison;
  suite.pendingBenchmarks = [];

  benchmark = (name, ...args) => {
    if (args.length === 0) {
      suite.pendingBenchmarks.push(name);
      return;
    }
    return suite.add(name, args[0], {
      beforeEach: async () => reporter.onStartCycle({ suite, benchmark, beforeCycleCallbacks }),
      afterEach: async () => reporter.onCompleteCycle({ suite, benchmark, afterCycleCallbacks }),
    });
  };

  fn();

  suites.push(suite);
}

suite = (name, fn) => addSuite({ name, fn, isComparison: false });
suite.only = (name, fn) => only.push(name) && suite(name, fn);
suite.skip = (name, fn) => skip.push(name) && suite(name, fn);

compare = (name, fn) => addSuite({ name, fn, isComparison: true });
compare.only = (name, fn) => only.push(name) && compare(name, fn);
compare.skip = (name, fn) => skip.push(name) && compare(name, fn);

async function run() {
  if (options.require) {
    for (let file of options.require) {
      if (file.startsWith(".")) {
        require(path.join(process.cwd(), file));
      } else {
        require(file);
      }
    }
  }

  let dirs = (program.args.length ? program.args : ["bench"])
    .filter((dir) => dir.indexOf("*") !== -1 || /\.(js|mjs|jsx|ts|tsx)$/.test(dir) === false)
    .map((dir) => (dir.indexOf("*") === -1 ? path.join(dir, "/**/*.js") : dir));

  let directFiles = (program.args.length ? program.args : []).filter((file) => file.indexOf("*") === -1 && /\.(js|mjs|jsx|ts|tsx)$/.test(file));

  let files = new Set([...fastGlob.sync(dirs), ...directFiles].map((file) => path.join(process.cwd(), file)));

  for (let file of files) {
    require(file);
  }

  if (options.forbidOnly && only.length) {
    console.error(`--forbid-only: .only() is present in ${JSON.stringify(only[0])}`);
    process.exitCode = 1;
    return;
  }

  if (options.forbidPending) {
    const group = suites.find((suite) => suite.pendingBenchmarks.length);
    if (group) {
      console.error(`--forbid-pending: ${JSON.stringify(group.pendingBenchmarks[0])} is pending in ${JSON.stringify(group.name)}`);
      process.exitCode = 1;
      return;
    }
  }

  await reporter.onStart(suites);
  return runNext();
}

module.exports = {
  run,
  compare,
  suite,
  before: (...args) => before(...args),
  after: (...args) => after(...args),
  beforeEach: (...args) => beforeEach(...args),
  afterEach: (...args) => afterEach(...args),
  beforeCycle: (...args) => beforeCycle(...args),
  afterCycle: (...args) => afterCycle(...args),
  benchmark: (...args) => benchmark(...args),
};
