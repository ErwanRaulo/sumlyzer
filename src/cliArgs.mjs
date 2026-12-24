import path from "node:path";
import { parseArgs } from "node:util";

import { UsageError } from "./errors.mjs";

const OPTIONS = /** @type {const} */ ({
  ff: { type: "boolean", default: false },
  script: { type: "string", default: "test" },
  junit: { type: "string" },
  concurrency: { type: "string", short: "c", default: "1" },
  changed: { type: "boolean", default: false },
  ref: { type: "string" },
  watch: { type: "boolean", short: "w", default: false },
  advice: { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false }
});

/** @param {string[]} argv */
function parseOptions(argv) {
  try {
    return parseArgs({ args: argv, options: OPTIONS }).values;
  }
  catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code?.startsWith("ERR_PARSE_ARGS")) {
      throw new UsageError(message);
    }
    throw error;
  }
}

/**
 * @param {string} raw
 * @param {number} maxConcurrency
 */
function parseConcurrency(raw, maxConcurrency) {
  const concurrency = Number.parseInt(raw, 10);
  if (!Number.isInteger(concurrency) || concurrency < 1 || String(concurrency) !== raw) {
    throw new UsageError(`--concurrency must be a positive integer, got "${raw}"`);
  }

  if (concurrency > maxConcurrency) {
    return {
      concurrency: maxConcurrency,
      notice: `--concurrency ${concurrency} exceeds the available parallelism (${maxConcurrency}), clamping to ${maxConcurrency}.`
    };
  }

  return { concurrency, notice: null };
}

/**
 * @param {string[]} argv
 * @param {{ cwd: string, maxConcurrency: number }} context
 * @returns {{ command: "version" } | { command: "help" | "run", config: import("./run.mjs").RunConfig, notices: string[] }}
 */
export function parseCliArgs(argv, { cwd, maxConcurrency }) {
  const options = parseOptions(argv);
  if (options.version) {
    return { command: "version" };
  }

  // Typically an unset variable in CI, which would silently change what runs.
  for (const name of /** @type {const} */ (["script", "junit", "ref"])) {
    if (options[name] === "") {
      throw new UsageError(`--${name} can't be empty`);
    }
  }

  const { concurrency, notice } = parseConcurrency(options.concurrency, maxConcurrency);

  if (options.ref !== undefined && !options.changed) {
    throw new UsageError("--ref only applies with --changed");
  }
  if (options.watch && options.junit) {
    throw new UsageError("--watch and --junit can't be combined");
  }

  return {
    command: options.help ? "help" : "run",
    notices: notice ? [notice] : [],
    config: Object.freeze({
      root: path.resolve(cwd),
      scriptName: options.script,
      ff: options.ff,
      junitPath: options.junit,
      concurrency,
      changed: options.changed,
      ref: options.ref,
      watch: options.watch,
      advice: options.advice
    })
  };
}

/** @param {Pick<import("./run.mjs").RunConfig, "scriptName" | "concurrency">} config */
export function helpText({ scriptName, concurrency }) {
  return `sumlyzer [options]

Runs each npm workspace's "${scriptName}" script, ${concurrency > 1 ? `${concurrency} at a time` : "one by one"}. Passing
workspaces collapse to a single line; failing ones print only the relevant
failure detail. Ends with an aggregated pass/fail summary table.

Options:
  --script <name>       npm script to run per workspace (default: "test")
  --ff                  fail fast: stop everything at the first failing test
                         (with --junit, running workspaces finish)
  --junit <path>        write an aggregated JUnit XML report to <path>
  -c, --concurrency <n> run up to <n> workspaces at once (default: 1)
  --changed             only run changed workspaces and the ones that depend on
                         them (git ref auto-detected, see --ref)
  --ref <ref>           git ref to diff against for --changed (default: auto-detect)
  -w, --watch           re-run on file change, only for changed workspaces
                         and the ones that depend on them (can't be combined
                         with --junit)
  --advice              after the run, list the workspaces whose test files would
                         run faster in a single process
  -v, --version         print the sumlyzer version
  -h, --help            show this help
`;
}
