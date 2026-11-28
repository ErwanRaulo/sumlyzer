// The protocol between the node:test reporter, which runs inside each workspace's
// process, and sumlyzer: one JSON object per stdout line.
export const FAIL_EVENT = "test:fail";
export const SUMMARY_EVENT = "test:summary";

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
 * @property {number} [durationMs] present once merged with the summary's own duration in parseReporterEvents
 */

/**
 * Parses the event lines back out of a workspace's captured stdout, in sumlyzer's process.
 * @param {string} output
 * @returns {{ counts: ReportedCounts | null, failures: ReportedFailure[] }}
 */
export function parseReporterEvents(output) {
  let counts = null;
  let durationMs = null;
  const failures = [];

  for (const rawLine of output.split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    let event;
    try {
      event = JSON.parse(line);
    }
    catch {
      continue;
    }

    if (event?.type === FAIL_EVENT && typeof event.name === "string") {
      failures.push({ name: event.name, durationMs: event.durationMs, error: event.error });
    }
    else if (event?.type === SUMMARY_EVENT && event.counts) {
      counts = event.counts;
      durationMs = event.durationMs;
    }
  }

  return {
    counts: counts ? { ...counts, durationMs } : null,
    failures
  };
}
