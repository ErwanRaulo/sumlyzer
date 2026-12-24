// The protocol between the node:test reporter, which runs inside each workspace's
// process, and sumlyzer: one JSON object per stdout line.
export const FAIL_EVENT = "test:fail";
export const SUMMARY_EVENT = "test:summary";
export const OUTPUT_EVENT = "test:output";
export const ISOLATION_EVENT = "test:isolation";
export const BAIL_EVENT = "test:bail";
export const BAIL_LINE = `\n${JSON.stringify({ type: BAIL_EVENT })}\n`;

export const JUNIT_DIR_ENV = "SUMLYZER_JUNIT_DIR";
export const FAIL_FAST_ENV = "SUMLYZER_FAIL_FAST";

/**
 * @typedef {object} ReportedError
 * @property {string} message
 * @property {string | null} stack
 */

/**
 * @typedef {object} ReportedFailure
 * @property {string} name
 * @property {number} durationMs
 * @property {ReportedError | null} error
 */

/**
 * @typedef {object} ReportedCounts
 * @property {number} tests
 * @property {number} pass
 * @property {number} fail
 * @property {number} skip
 * @property {number} todo
 * @property {number} cancelled
 * @property {number} durationMs
 */

/**
 * What the tests of a failing file printed.
 * @typedef {object} ReportedOutput
 * @property {string} file
 * @property {string} text
 */

/** @param {string} line */
function parseEvent(line) {
  if (!line.startsWith("{")) {
    return null;
  }
  try {
    return JSON.parse(line);
  }
  catch {
    return null;
  }
}

/**
 * A script running `node --test` several times emits one summary each time.
 * @param {ReportedCounts | null} total
 * @param {ReportedCounts} counts
 * @returns {ReportedCounts}
 */
function addCounts(total, counts) {
  return total === null ? counts : {
    tests: total.tests + counts.tests,
    pass: total.pass + counts.pass,
    fail: total.fail + counts.fail,
    skip: total.skip + counts.skip,
    todo: total.todo + counts.todo,
    cancelled: total.cancelled + counts.cancelled,
    durationMs: total.durationMs + counts.durationMs
  };
}

/** Tells, chunk after chunk of a workspace's stdout, whether its reporter gave up at a failure. */
export function createBailDetector() {
  let tail = "";

  return (/** @type {Buffer} */ chunk) => {
    const text = tail + chunk.toString("latin1");
    tail = text.slice(-BAIL_LINE.length);
    return text.includes(BAIL_LINE);
  };
}

/**
 * Parses the event lines back out of a workspace's captured stdout, in sumlyzer's process.
 * @param {string} output
 */
export function parseReporterEvents(output) {
  /** @type {ReportedCounts | null} */
  let counts = null;
  /** @type {ReportedFailure[]} */
  const failures = [];
  /** @type {ReportedOutput[]} */
  const testOutputs = [];
  let isolationSavingMs = 0;

  for (const line of output.split("\n")) {
    const event = parseEvent(line.trim());

    if (event?.type === BAIL_EVENT) {
      return { counts: null, failures, testOutputs, isolationSavingMs: 0 }; // Counts of a previous `node --test` would look complete.
    }
    if (event?.type === FAIL_EVENT && typeof event.name === "string") {
      failures.push({ name: event.name, durationMs: event.durationMs, error: event.error });
    }
    else if (event?.type === OUTPUT_EVENT && typeof event.text === "string") {
      testOutputs.push({ file: event.file, text: event.text });
    }
    else if (event?.type === ISOLATION_EVENT && typeof event.savingMs === "number") {
      isolationSavingMs += event.savingMs;
    }
    else if (event?.type === SUMMARY_EVENT && event.counts) {
      counts = addCounts(counts, { ...event.counts, durationMs: event.durationMs });
    }
  }

  return { counts, failures, testOutputs, isolationSavingMs };
}
