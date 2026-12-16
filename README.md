# buffalo-test

Performance test runner based on BuffaloBench and inspired by Mocha

The purpose of this plugin is not only run benchmarks but to allow the developers to ensure that their application performance does not drops between commits or pull requests. 
By default it will fail if performance drops a certain percentage (2.5% by default). 

To accomplish this task it will save a history based on the current git head id, package version or current date (git by default)

# Table of Contents

- [buffalo-test](#buffalo-test)
- [Table of Contents](#table-of-contents)
- [Install](#install)
- [Use](#use)
  - [Example](#example)
  - [Hooks](#hooks)
  - [Tests](#tests)
  - [Exclusive tests and inclusive tests](#exclusive-tests-and-inclusive-tests)
- [Comand-line usage](#comand-line-usage)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Legal](#legal)



# Install

You can get this library as a [Node.js](https://nodejs.org/en/) module available through the [npm registry](https://www.npmjs.com/):

```bash
npm install buffalo-test
```

# Use 

Create a folder for your tests in your project (default `bench`) and put your files in there.

```javascript
let { compare, suite, benchmark } = require("buffalo-test");

compare("regex vs string", () => {
  benchmark("RegExp#test", () => /orl/.test("Hello World!"));
  benchmark("String#indexOf", () => "Hello World!".indexOf("o") > -1);
});

suite("suite only", () => {
  benchmark("suite only", () => /o/.test("Hello World!"));
});
```

To run the benchmarks with the local installation, add a `bench` script to
your project's `package.json`:

```json
{
  "scripts": {
    "bench": "buffalo-test"
  }
}
```

Then run:

```bash
npm run bench
```

If you prefer to run the CLI directly, install it globally with npm and run it
from your project directory. Keep the local dependency for benchmark files
that import `buffalo-test`.

```bash
npm install --global buffalo-test
buffalo-test
```

The output will look like this:
```bash

    Compare: regex vs string
        ✔ RegExp#test 6.104s (15,844,390 ops/sec)
        ✔ String#indexOf 6.075s (495,271,182 ops/sec)
        Compare: regex vs string completed in 12.179s, String#indexOf was fastest by 96.801%

    Suite: suite only
        ✔ suite only 5.871s (22,695,850 ops/sec)
        Suite: suite only passed in 5.871s

3 passing (18.05s)
```

## Example

See the [bench/index.js](bench/index.js) file.

## Hooks 

Buffalo-test provides the same hooks as mocha, `before()`, `after()`, `beforeEach()` and `afterEach()`. `before()` and `after()` run only once by suite. `beforeEach()` and `afterEach()` run before and after each benchmark respectively. 

Also `beforeCycle()` and `afterCycle()` can be used to run code before and after the benchmark cycle.

All six hooks accept either `hook(callback)` or `hook(description, callback)`.
If a hook fails, the reporter includes its description in the failure details.

```javascript
before("prepare the dataset", () => {
  // Set up data for the suite.
});
```

## Tests 
Although buffalo-test is not a test-runner, you can run tests using `expect.js` or another library to check in each cycle that the benchmark is good.

Failed benchmarks, errors or test non cycle will be showed in the terminal as mocha does.

Declare `benchmark("optimize parser")` inside a suite or comparison to mark it
as pending. The reporter lists it without running it or recording measurements.

## Exclusive tests and inclusive tests

As with mocha, you can run `only` benchmarks by appending `.only()` or skip them by appending `.skip()` to the desired suite. 

In CI, use `npm run bench -- --forbid-only --forbid-pending` to
reject focused groups and benchmarks declared without a callback. The CLI
checks all loaded declarations before running hooks or updating history, even
if a group would not run. `.skip()` by itself does not declare a pending benchmark.

# Comand-line usage

```bash
Usage: buffalo-test [options] [dirs...]

Performance test runner based on BuffaloBench and inspired by Mocha

Options:
  -v, --version                   Output the version number
  -r, --reporter <spec>           Reporter to use (default: "spec")
  --enable-regressions            Allow benchmark regressions, if false benchmark will fail if there is a regression (default: false)
  --error-margin <margin>         Fail benchmark if performance drops this percentage amount (default: 2.5)
  --ignore-internals              Ignore internal modules when logging (default: true)
  --ignore-node-modules           Ignore node modules when logging (default: true)
  -R, --repository <repository>   Repository to use (default: "file")
  -t, --tag <tag>                 Tag to be used to identify this run (default: "git")
  -T, --tag-date-format <format>  Date format for the date tag (default: "YYYY-MM-DD")
  --file-name <file-name>         File to be used by the file repository (default: "bench/.buffalo-test.json")
  --require                       Files to require before tests
  --forbid-only                   Fail if a suite or comparison uses .only()
  --forbid-pending                Fail if a benchmark is declared without a callback
  -h, --help                      Display help for command

Available reporters:
 - spec

Available repositories:
 - file
```

Use `npm run bench -- --tag date` to group benchmark runs by UTC date
(`YYYY-MM-DD` by default). A new run on the same date replaces the previous
entry for that date. Entries for other dates remain in the history.

# Roadmap

- Add --bail option
- Implement option to load config from package.json or file
- Add init command
- Add create command

# Contributing
-   Use prettify and eslint to lint your code.
-   Update the readme with an example if you add or change any functionality.

# Legal

Author: [Masquerade Circus](http://masquerade-circus.net). License [Apache-2.0](https://opensource.org/licenses/Apache-2.0)
