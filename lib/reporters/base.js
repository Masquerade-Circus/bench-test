const { performance } = require("node:perf_hooks");
const { program } = require("commander");

program.option("--enable-regressions", "Allow benchmark regressions, if false benchmark will fail if there is a regression", false);
program.option("--error-margin <margin>", "Fail benchmark if performance drops this percentage amount", 2.5);

function formatNumber(num) {
  let n = Number(Number(num).toFixed(2));
  n = n > 1000 ? Math.round(n) : n;
  let s = String(n);
  let sparts = s.split(".");
  let s1 = sparts[0];
  let s2 = sparts[1] || "00";
  return (
    [
      ...[...s1]
        .reverse()
        .join("")
        .replace(/(\d{3})(?=\d)/g, "$1,")
    ]
      .reverse()
      .join("") +
    "." +
    s2
  );
}

function getStack(err) {
  const stack = err.stack.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("at ") && line.endsWith(")"));

  let logStack = [];

  for (const logLineDetails of stack) {
    let isInternal = /\(internal\//gi.test(logLineDetails);
    let isNodeModule = /\/node_modules\//gi.test(logLineDetails);
    let functionName = "";
    if (/\s\(.*\)/gi.test(logLineDetails)) {
      functionName = logLineDetails
        .replace(/^at\s+/, "")
        .replace(/\s\(.*\)/gi, "")
        .replace("async ", "");
      const bracketStart = functionName.indexOf("[");
      const bracketEnd = functionName.lastIndexOf("]");
      if (bracketStart !== -1 && bracketEnd > bracketStart) {
        functionName = functionName.slice(0, bracketStart) + functionName.slice(bracketEnd + 1);
      }
      functionName = functionName.replace(/(Object|Context)\./gi, "");
    }
    const locationStart = logLineDetails.lastIndexOf("(");
    const path = locationStart === -1 ? logLineDetails : logLineDetails.slice(locationStart + 1, -1);
    logStack.push({
      functionName,
      path,
      isInternal,
      isNodeModule
    });
  }

  return logStack;
}

class BaseReporter {
  startTime = null;
  endTime = null;
  totalTimeInSeconds = null;
  suitesTimeInSeconds = null;
  benchmarkCount = 0;
  errorCount = 0;
  passedBenchmarks = 0;
  benchmarkLength = 0;
  errors = [];

  constructor(repository) {
    this.repository = repository;
  }

  // Invoked when the runner starts
  async onStart(suites) {
    this.startTime = performance.now();
    this.benchmarkLength = suites.reduce((count, suite) => count + suite.benchmarks.length, 0);
    await this.repository.load();
  }

  // Invoked when a suite is started
  async onStartSuite({ suite, beforeCallbacks }) {
    let beforeError = null;
    let description;
    try {
      for (const [callback, label] of beforeCallbacks) {
        description = label;
        await callback();
      }
    } catch (error) {
      beforeError = error;
      suite.error = error;
      this.errorCount += 1;
      this.errors.push({
        err: error,
        benchmarkName: "before hook",
        description,
        suiteName: suite.name,
        stack: getStack(error)
      });
    }

    return { beforeError };
  }

  // Invoked when a suite ends
  async onCompleteSuite({ suite, afterCallbacks }) {
    // BuffaloBench finalizes totalTime after the suite's after hook returns.
    let totalTimeInSeconds = Number(((performance.now() - suite.stamp) / 1000).toFixed(2));
    let sortedSuites;
    let first;
    let second;
    let difference;
    let percentageDifference;

    if (suite.isComparison && suite.benchmarks.length >= 2) {
      const benchmarks = suite.benchmarks
        .filter((benchmark) => !benchmark.error && !benchmark.beforeEachError && Number.isFinite(benchmark.hz) && benchmark.hz > 0)
        .sort((a, b) => b.hz - a.hz);
      if (benchmarks.length >= 2) {
        first = benchmarks[0];
        second = benchmarks[benchmarks.length - 1];
        percentageDifference = Math.trunc(((100 / second.hz) * first.hz - 100) * 100) / 100;
      }
    }

    let afterError = null;
    let description;

    try {
      for (const [callback, label] of afterCallbacks) {
        description = label;
        await callback();
      }
    } catch (error) {
      afterError = error;
      suite.error = error;
      this.errorCount += 1;
      this.errors.push({
        err: error,
        benchmarkName: "after hook",
        description,
        suiteName: suite.name,
        stack: getStack(error)
      });
    }

    return {
      afterError,
      beforeError: suite.error,
      sortedSuites,
      first,
      second,
      difference,
      percentageDifference,
      totalTimeInSeconds
    };
  }

  // Invoked when a benchmark starts
  async onStartBenchmark({ suite, benchmark, beforeEachCallbacks }) {
    let beforeEachError = null;
    let description;
    try {
      for (const [callback, label] of beforeEachCallbacks) {
        description = label;
        await callback();
      }
    } catch (error) {
      beforeEachError = error;
      this.errorCount += 1;
      benchmark.beforeEachError = beforeEachError;
      this.errors.push({
        err: error,
        benchmarkName: `beforeEach hook for ${benchmark.name}`,
        description,
        suiteName: suite.name,
        stack: getStack(error)
      });
    }
    this.benchmarkCount += 1;
    return { beforeEachError };
  }

  async onStartCycle({ suite, benchmark, beforeCycleCallbacks }) {
    let beforeCycleError = null;
    let description;
    try {
      for (const [callback, label] of beforeCycleCallbacks) {
        description = label;
        await callback();
      }
    } catch (error) {
      beforeCycleError = error;
      this.errorCount += 1;
      benchmark.beforeEachError = beforeCycleError;
      this.errors.push({
        err: error,
        benchmarkName: `beforeCycle hook for ${benchmark.name}`,
        description,
        suiteName: suite.name,
        stack: getStack(error)
      });
    }
    this.benchmarkCount += 1;
    return { beforeCycleError };
  }

  async onCompleteCycle({ suite, benchmark, afterCycleCallbacks }) {
    let afterCycleError = null;
    let description;
    try {
      for (const [callback, label] of afterCycleCallbacks) {
        description = label;
        await callback();
      }
    } catch (error) {
      afterCycleError = error;
      this.errorCount += 1;
      benchmark.beforeEachError = afterCycleError;
      this.errors.push({
        err: error,
        benchmarkName: `afterCycle hook for ${benchmark.name}`,
        description,
        suiteName: suite.name,
        stack: getStack(error)
      });
    }
    this.benchmarkCount += 1;
    return { afterCycleError };
  }

  // Invoked when a benchmark completes
  async onCompleteBenchmark({ suite, benchmark, afterEachCallbacks }) {
    let seconds = parseFloat(benchmark.totalTime / 1000).toFixed(2);
    let speed = formatNumber(benchmark.hz.toFixed(3));
    let previousRun = this.repository.getPreviousBenchmarkRun({ suite, benchmark, sameTag: true });
    let improvement = this.getImprovementSummary({ benchmark, previousRun });
    let regression = this.getRegressionSummary({ benchmark, previousRun });

    let isRegression = Object.keys(regression).length > 0;
    let isImprovement = Object.keys(improvement).length > 0;

    if (!benchmark.error && isRegression && !program.opts().enableRegressions) {
      benchmark.error = new Error("Regression error");
    }

    if (benchmark.beforeEachError || benchmark.error) {
      if (!benchmark.beforeEachError) {
        this.errorCount += 1;
        this.errors.push({
          err: benchmark.error,
          benchmarkName: benchmark.name,
          suiteName: suite.name,
          stack: getStack(benchmark.error)
        });
      }
    } else {
      this.passedBenchmarks += 1;
    }

    let afterEachError = null;
    let description;
    try {
      for (const [callback, label] of afterEachCallbacks) {
        description = label;
        await callback();
      }
    } catch (error) {
      afterEachError = error;
      benchmark.error = error;
      this.errorCount += 1;
      this.errors.push({
        err: error,
        benchmarkName: `afterEach hook for ${benchmark.name}`,
        description,
        suiteName: suite.name,
        stack: getStack(error)
      });
    }

    return {
      afterEachError,
      beforeEachError: benchmark.beforeEachError,
      err: benchmark.error || null,
      errorNumber: this.errorCount,
      seconds,
      speed,
      isRegression,
      isImprovement,
      improvement,
      regression
    };
  }

  getRegressionSummary({ benchmark, previousRun }) {
    if (previousRun) {
      let difference = previousRun.hz - benchmark.hz;
      let percentageDifference = parseFloat(((difference / previousRun.hz) * 100).toFixed(3));
      if (percentageDifference >= program.opts().errorMargin) {
        return {
          difference,
          percentageDifference
        };
      }
    }

    return {};
  }

  getImprovementSummary({ benchmark, previousRun }) {
    if (previousRun) {
      let difference = benchmark.hz - previousRun.hz;
      let percentageDifference = parseFloat(((difference / benchmark.hz) * 100).toFixed(3));
      if (percentageDifference >= program.opts().errorMargin) {
        return {
          difference,
          percentageDifference
        };
      }
    }

    return {};
  }

  // Invoked when all the suites have finished
  async onComplete(suites) {
    this.suitesTimeInSeconds = Number((suites.reduce((totalTime, suite) => totalTime + suite.totalTime, 0) / 1000).toFixed(3));
    this.endTime = performance.now();
    this.totalTimeInSeconds = parseFloat(((this.endTime - this.startTime) / 1000).toFixed(3));
    this.repository.addRun(suites);
    await this.repository.save();
  }
}

module.exports = BaseReporter;
