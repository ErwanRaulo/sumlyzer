import { FAIL_FAST_ENV, JUNIT_DIR_ENV, parseReporterEvents } from "./nodeTestEvents.mjs";

// URL, not path: Windows' ESM loader rejects "D:\..." specifiers.
const TEST_EVENT_REPORTER_URL = new URL("./nodeTestReporter.mjs", import.meta.url).href;
const JUNIT_REPORTER_URL = new URL("./nodeTestJunitReporter.mjs", import.meta.url).href;

export { createBailDetector } from "./nodeTestEvents.mjs";

export const SINGLE_PROCESS_FLAG = Number.parseInt(process.versions.node, 10) < 24
  ? "--experimental-test-isolation=none"
  : "--test-isolation=none";

const OWN_TEST_REPORTER_FLAG = /--test-reporter(?!-destination)\b/;

/** @param {string} scriptCommand */
export function hasOwnReporter(scriptCommand) {
  return OWN_TEST_REPORTER_FLAG.test(scriptCommand);
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {{ junitDir?: string, failFast?: boolean }} [options]
 */
export function prepareEnv(env, { junitDir, failFast = false } = {}) {
  const existing = env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : "";
  const reporterUrls = junitDir ? [TEST_EVENT_REPORTER_URL, JUNIT_REPORTER_URL] : [TEST_EVENT_REPORTER_URL];
  const reporterFlags = reporterUrls.map((url) => `--test-reporter="${url}" --test-reporter-destination=stdout`).join(" ");

  // If sumlyzer itself is invoked from inside a node:test run or a sumlyzer one, these vars would otherwise leak.
  const rest = { ...env };
  delete rest.NODE_TEST_CONTEXT;
  delete rest[FAIL_FAST_ENV];
  return { ...rest, ...(junitDir && { [JUNIT_DIR_ENV]: junitDir }), ...(failFast && { [FAIL_FAST_ENV]: "1" }), NODE_OPTIONS: `${existing}${reporterFlags}` };
}

/** @param {string} output */
function stripNpmNoise(output) {
  return output.replace(/^npm warn .*\n?/gm, "");
}

/**
 * Workspaces that don't run through node:test never emit our events: `output`
 * keeps their raw (npm-noise-stripped) output so failures are still visible.
 * @param {{ stdout: string, stderr: string }} captured
 */
export function parseResult({ stdout, stderr }) {
  return { ...parseReporterEvents(stdout), output: stripNpmNoise(stdout + stderr).trim() };
}
