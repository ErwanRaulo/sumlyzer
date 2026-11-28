#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";

import { helpText, parseCliArgs } from "../src/cliArgs.mjs";
import { SumlyzerError } from "../src/errors.mjs";
import { main } from "../src/run.mjs";
import * as reporter from "../src/reporter.mjs";

function readVersion() {
  return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
}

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

  const { failed } = await main(parsed.config, { reporter });
  return failed ? 1 : 0;
}

try {
  process.exitCode = await cli(process.argv.slice(2));
}
catch (error) {
  if (!(error instanceof SumlyzerError)) {
    throw error;
  }
  reporter.printFatal(error);
  process.exitCode = 1;
}
