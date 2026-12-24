import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { helpText, parseCliArgs } from "../src/cliArgs.mjs";
import { UsageError } from "../src/errors.mjs";

const CONTEXT = { cwd: "project", maxConcurrency: 4 };

function parse(argv, context = CONTEXT) {
  return parseCliArgs(argv, context);
}

function assertUsageError(argv, pattern) {
  assert.throws(() => parse(argv), (error) => {
    assert.ok(error instanceof UsageError);
    assert.match(error.message, pattern);
    assert.match(error.message, /Run "sumlyzer --help" for usage\.$/);
    return true;
  });
}

describe("parseCliArgs", () => {
  it("returns the defaults as a frozen config, with an absolute root", () => {
    const { command, config, notices } = parse([]);

    assert.equal(command, "run");
    assert.deepEqual(notices, []);
    assert.deepEqual(config, {
      root: path.resolve("project"),
      scriptName: "test",
      ff: false,
      junitPath: undefined,
      concurrency: 1,
      changed: false,
      ref: undefined,
      watch: false,
      advice: false
    });
    assert.ok(Object.isFrozen(config));
  });

  it("maps every option to the config", () => {
    const { config } = parse(["--script", "check", "--ff", "--junit", "out.xml", "-c", "3", "--changed", "--ref", "main", "--advice"]);

    assert.equal(config.scriptName, "check");
    assert.equal(config.ff, true);
    assert.equal(config.advice, true);
    assert.equal(config.junitPath, "out.xml");
    assert.equal(config.concurrency, 3);
    assert.equal(config.changed, true);
    assert.equal(config.ref, "main");
  });

  it("--version wins over everything else, even invalid options", () => {
    assert.deepEqual(parse(["-v", "-c", "abc"]), { command: "version" });
  });

  it("--help returns the config so the help can reflect it", () => {
    const { command, config } = parse(["-h", "--script", "check"]);

    assert.equal(command, "help");
    assert.equal(config.scriptName, "check");
  });

  it("clamps --concurrency to the available parallelism, with a notice", () => {
    const { config, notices } = parse(["-c", "10"]);

    assert.equal(config.concurrency, 4);
    assert.deepEqual(notices, ["--concurrency 10 exceeds the available parallelism (4), clamping to 4."]);
  });

  for (const invalid of ["0", "1.5", "abc", "-1", "2x", "01"]) {
    it(`rejects --concurrency=${invalid}`, () => {
      assertUsageError([`--concurrency=${invalid}`], /--concurrency must be a positive integer, got "/);
    });
  }

  it("rejects --ref without --changed", () => {
    assertUsageError(["--ref", "HEAD"], /--ref only applies with --changed/);
  });

  for (const name of ["script", "junit", "ref"]) {
    it(`rejects an empty --${name}`, () => {
      assertUsageError(["--changed", `--${name}`, ""], new RegExp(`--${name} can't be empty`));
    });
  }

  it("rejects --watch with --junit", () => {
    assertUsageError(["-w", "--junit", "out.xml"], /--watch and --junit can't be combined/);
  });

  it("turns parseArgs errors into usage errors", () => {
    assertUsageError(["--unknown-flag"], /Unknown option '--unknown-flag'/);
    assertUsageError(["foo"], /does not take positional arguments/);
    assertUsageError(["--script"], /argument missing/);
  });
});

describe("helpText", () => {
  it("reflects the script name and the concurrency", () => {
    assert.match(helpText({ scriptName: "check", concurrency: 1 }), /each npm workspace's "check" script, one by one\./);
    assert.match(helpText({ scriptName: "test", concurrency: 3 }), /"test" script, 3 at a time\./);
  });

  for (const file of ["README.md", "docs/index.html"]) {
    it(`lists the same options as ${file}`, () => {
      const documented = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      const options = helpText({ scriptName: "test", concurrency: 1 }).match(/^ {2}(-\w, )?--\w+/gm) ?? [];

      assert.ok(options.length > 0);
      for (const option of options) {
        assert.ok(documented.includes(option.trim()), `${option.trim()} is missing from ${file}`);
      }
    });
  }
});
