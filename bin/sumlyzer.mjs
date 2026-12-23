#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";

import { helpText, parseCliArgs } from "../src/cliArgs.mjs";
import { InterruptedError, SumlyzerError } from "../src/errors.mjs";
import { main } from "../src/run.mjs";
import * as githubReporter from "../src/githubReporter.mjs";
import * as terminalReporter from "../src/reporter.mjs";

const reporter = process.env.GITHUB_ACTIONS === "true" ? githubReporter : terminalReporter;

function readVersion() {
  return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
}

// The only signal handlers: a second Ctrl+C gets Node's default, immediate exit.
function interruptSignal() {
  const controller = new AbortController();
  for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) {
    process.once(signal, () => controller.abort(new InterruptedError(signal)));
  }

  return controller.signal;
}

/** @param {string[]} argv */
async function cli(argv) {
  const parsed = parseCliArgs(argv, { cwd: process.cwd(), maxConcurrency: availableParallelism() });
  if (parsed.command === "version") {
    reporter.printLine(readVersion());
    return 0;
  }

  parsed.notices.forEach(reporter.printNotice);
  if (parsed.command === "help") {
    reporter.printLine(helpText(parsed.config));
    return 0;
  }

  const { failed } = await main(parsed.config, { reporter, signal: interruptSignal() });
  return failed ? 1 : 0;
}

try {
  process.exitCode = await cli(process.argv.slice(2));
}
catch (error) {
  if (error instanceof InterruptedError) {
    // Without waiting for the killed scripts' output to drain.
    process.exit(error.exitCode);
  }
  if (!(error instanceof SumlyzerError)) {
    throw error;
  }
  reporter.printFatal(error);
  process.exitCode = 1;
}
