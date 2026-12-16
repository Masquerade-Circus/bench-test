const { program } = require("commander");
const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const path = require("path");
const { execFile } = require("node:child_process");
let packageJson = require(path.join(process.cwd(), "package.json"));

dayjs.extend(utc);

program
  .option("-t, --tag <tag>", "Tag to be used to identify this run", "git")
  .option("-T, --tag-date-format <format>", "Date format for the date tag", "YYYY-MM-DD");

async function getTag(type) {
  return new Promise((resolve, reject) => {
    if (type === "git") {
      // Git is a local CLI prerequisite resolved through the invoking user's PATH.
      // eslint-disable-next-line sonarjs/no-os-command-from-path
      return execFile("git", ["rev-parse", "HEAD"], (err, tag) => (err ? reject(err) : resolve(String(tag).trim())));
    }

    if (type === "version") {
      return packageJson.version ? resolve(packageJson.version) : reject(new Error("No version found in package.json"));
    }

    if (type === "date") {
      let format = program.opts().tagDateFormat || "YYYY-MM-DD";
      return resolve(dayjs.utc().format(format));
    }

    resolve(type);
  });
}

class BaseRepository {
  runs = [];
  tag = null;

  addRun(suites) {
    let obj = {
      tag: this.tag,
      timestamp: new Date(),
      suites: {}
    };
    for (let suite of suites) {
      obj.suites[suite.name] = {};
      for (let i = 0, l = suite.benchmarks.length; i < l; i++) {
        let benchmark = suite.benchmarks[i];

        let previousRun = this.getPreviousBenchmarkRun({ suite, benchmark, sameTag: true });
        if ((benchmark.error && previousRun) || (!program.opts().enableRegressions && previousRun && previousRun.meanTime < benchmark.meanTime)) {
          obj.suites[suite.name][benchmark.name] = previousRun;
        } else if (!benchmark.error) {
          obj.suites[suite.name][benchmark.name] = {
            hz: benchmark.hz,
            meanTime: benchmark.meanTime,
            medianTime: benchmark.medianTime,
            standardDeviation: benchmark.standardDeviation,
            maxTime: benchmark.maxTime,
            minTime: benchmark.minTime
          };
        }
      }
    }
    this.runs.unshift(obj);
  }

  async load() {
    this.runs = [];
    const tag = program.opts().tag || "git";

    this.tag = await getTag(tag);
  }

  save() {
    let runs = this.runs;

    let seen = [];
    runs = runs.filter((run) => {
      if (seen.indexOf(run.tag) > -1) {
        return false;
      }
      seen.push(run.tag);
      return true;
    });

    this.runs = runs;
  }

  getPreviousBenchmarkRun({ suite, benchmark, sameTag = false }) {
    for (let run of this.runs) {
      if (sameTag && run.tag !== this.tag) {
        continue;
      }
      if (run.suites[suite.name] && run.suites[suite.name][benchmark.name]) {
        return run.suites[suite.name][benchmark.name];
      }
    }
  }
}

module.exports = BaseRepository;
