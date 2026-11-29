import { FAIL_EVENT, SUMMARY_EVENT } from "./nodeTestEvents.mjs";

/**
 * @typedef {object} NodeTestFailEvent
 * @property {"test:fail"} type
 * @property {object} data
 * @property {string} data.name
 * @property {object} [data.details]
 * @property {number} [data.details.duration_ms]
 * @property {Error & { cause?: Error }} [data.details.error]
 */

/**
 * @typedef {object} NodeTestSummaryEvent
 * @property {"test:summary"} type
 * @property {object} data
 * @property {string} [data.file] absent only on the one aggregate summary emitted at the end of the run
 * @property {number} data.duration_ms
 * @property {object} data.counts
 * @property {number} data.counts.tests
 * @property {number} data.counts.passed
 * @property {number} data.counts.failed
 * @property {number} data.counts.skipped
 * @property {number} data.counts.todo
 * @property {number} data.counts.cancelled
 */

/** @typedef {NodeTestFailEvent | NodeTestSummaryEvent | { type: string, data: object }} NodeTestEvent */

/**
 * @param {Error & { cause?: Error }} [error]
 * @returns {import("./nodeTestEvents.mjs").ReportedError | null}
 */
function pickError(error) {
  if (!error) {
    return null;
  }
  // node:test wraps assertion failures in an ERR_TEST_FAILURE error whose own .stack
  // has no frames; the actual file:line trace lives on .cause (e.g. an AssertionError).
  return { message: error.message ?? String(error), stack: error.cause?.stack ?? error.stack ?? null };
}

/**
 * @param {NodeTestEvent} event
 * @returns {event is NodeTestFailEvent}
 */
function isFailEvent(event) {
  return event.type === "test:fail";
}

/**
 * @param {NodeTestEvent} event
 * @returns {event is NodeTestSummaryEvent}
 */
function isSummaryEvent(event) {
  return event.type === "test:summary";
}

/**
 * node:test emits a "test:summary" per file plus one aggregate at the end.
 * the aggregate is the only one without a "file" attached.
 * @param {NodeTestSummaryEvent["data"]} data
 * @returns {boolean}
 */
function isAggregateSummary(data) {
  return data.file == null;
}

/**
 * The node:test custom reporter. Runs inside the spawned workspace's process,
 * so it only imports the protocol.
 * @param {AsyncIterable<NodeTestEvent>} source
 * @returns {AsyncGenerator<string>}
 */
export default async function* nodeTestReporter(source) {
  for await (const event of source) {
    if (isFailEvent(event)) {
      const line = {
        type: FAIL_EVENT,
        name: event.data.name,
        durationMs: event.data.details?.duration_ms ?? 0,
        error: pickError(event.data.details?.error)
      };
      yield `${JSON.stringify(line)}\n`;
      continue;
    }

    if (isSummaryEvent(event) && isAggregateSummary(event.data)) {
      const { counts, duration_ms: durationMs } = event.data;
      const line = {
        type: SUMMARY_EVENT,
        counts: {
          tests: counts.tests,
          pass: counts.passed,
          fail: counts.failed,
          skip: counts.skipped,
          todo: counts.todo,
          cancelled: counts.cancelled
        },
        durationMs
      };
      yield `${JSON.stringify(line)}\n`;
    }
  }
}
