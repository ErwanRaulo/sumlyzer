import { parseReporterEvents } from "./nodeTestEvents.mjs";

// URL, not path: Windows' ESM loader rejects "D:\..." specifiers.
const TEST_EVENT_REPORTER_URL = new URL("./nodeTestReporter.mjs", import.meta.url).href;

const OWN_TEST_REPORTER_FLAG = /--test-reporter(?!-destination)\b/;

/** @param {string} scriptCommand */
export function hasOwnReporter(scriptCommand) {
  return OWN_TEST_REPORTER_FLAG.test(scriptCommand);
}

// node unescapes "\\" inside quoted NODE_OPTIONS values.
/** @param {string} value */
function quoteNodeOption(value) {
  return `"${value.replace(/[\\"]/g, "\\$&")}"`;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {string} [junitDestPath]
 * @returns {NodeJS.ProcessEnv}
 */
export function prepareEnv(env, junitDestPath) {
  const existing = env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : "";
  const testReporterFlags = `--test-reporter=${quoteNodeOption(TEST_EVENT_REPORTER_URL)} --test-reporter-destination=stdout`;
  const junitFlags = junitDestPath ? ` --test-reporter=junit --test-reporter-destination=${quoteNodeOption(junitDestPath)}` : "";
  
  // Drop NODE_TEST_CONTEXT: if sumlyzer itself is invoked from inside a node:test run, this var would otherwise leak.
  const rest = { ...env };
  delete rest.NODE_TEST_CONTEXT;
  return { ...rest, NODE_OPTIONS: `${existing}${testReporterFlags}${junitFlags}` };
}

/** @param {string} output */
function stripNpmNoise(output) {
  return output.replace(/^npm warn .*\n?/gm, "");
}

/**
 * Workspaces that don't run through node:test never emit our events: `output`
 * keeps their raw (npm-noise-stripped) output so failures are still visible.
 * @param {{ stdout: string, stderr: string }} captured
 * @returns {{ counts: import("./nodeTestEvents.mjs").ReportedCounts | null, failures: import("./nodeTestEvents.mjs").ReportedFailure[], output: string }}
 */
export function parseResult({ stdout, stderr }) {
  return { ...parseReporterEvents(stdout), output: stripNpmNoise(stdout + stderr).trim() };
}
