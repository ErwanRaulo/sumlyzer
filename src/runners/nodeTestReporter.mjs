import path from "node:path";

import { BAIL_LINE, FAIL_EVENT, FAIL_FAST_ENV, ISOLATION_EVENT, OUTPUT_EVENT, SUMMARY_EVENT } from "./nodeTestEvents.mjs";

/**
 * @typedef {object} NodeTestFailEvent
 * @property {"test:fail"} type
 * @property {object} data
 * @property {string} data.name
 * @property {string} [data.file]
 * @property {string | boolean} [data.todo]
 * @property {object} [data.details]
 * @property {number} [data.details.duration_ms]
 * @property {Error & { cause?: Error, failureType?: string }} [data.details.error]
 */

/**
 * @typedef {object} NodeTestSummaryEvent
 * @property {"test:summary"} type
 * @property {object} data
 * @property {string} [data.file] absent only on the one aggregate summary emitted at the end of the run
 * @property {boolean} [data.success]
 * @property {number} data.duration_ms
 * @property {object} data.counts
 * @property {number} data.counts.tests
 * @property {number} data.counts.passed
 * @property {number} data.counts.failed
 * @property {number} data.counts.skipped
 * @property {number} data.counts.todo
 * @property {number} data.counts.cancelled
 */

/**
 * @typedef {object} NodeTestOutputEvent
 * @property {"test:stdout" | "test:stderr"} type
 * @property {{ file: string, message: string }} data
 */

/** @typedef {NodeTestFailEvent | NodeTestSummaryEvent | NodeTestOutputEvent | { type: string, data: object }} NodeTestEvent */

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
 * @param {NodeTestEvent} event
 * @returns {event is NodeTestOutputEvent}
 */
function isOutputEvent(event) {
  return event.type === "test:stdout" || event.type === "test:stderr";
}

/**
 * Whether the event is about the file as a whole, which node:test handles as a test.
 * @param {{ name?: string, file?: string }} data
 */
function isWholeFile({ name, file }) {
  return Boolean(name && file) && path.resolve(/** @type {string} */ (name)) === path.resolve(/** @type {string} */ (file));
}

/**
 * node:test holds a file's "test:fail" back until the files before it are done, but emits its
 * "test:complete" right away (since Node.js 24). Not for the file itself, which only says
 * "test failed": what it printed, held back too, tells why.
 * @param {NodeTestEvent} event
 * @returns {event is NodeTestFailEvent}
 */
function isEarlyFailEvent(event) {
  if (event.type !== "test:complete") {
    return false;
  }
  const data = /** @type {NodeTestFailEvent["data"] & { details?: { passed?: boolean } }} */ (event.data);
  return data.details?.passed === false && !isWholeFile(data);
}

/**
 * A failing todo test doesn't fail the run, and a suite only repeats its tests' failures.
 * @param {NodeTestFailEvent["data"]} data
 */
function isReportedFailure({ todo, details }) {
  return (todo === undefined || todo === false) && details?.error?.failureType !== "subtestsFailed";
}

/** Keeps what each test file prints until it's known whether the file fails. */
class FileOutputs {
  /** @type {Map<string, { file: string, text: string }>} */
  #outputs = new Map();
  /** @type {Set<string>} */
  #failedPaths = new Set();

  /** @param {NodeTestOutputEvent["data"]} data */
  add({ file, message }) {
    const filePath = path.resolve(file);
    const text = (this.#outputs.get(filePath)?.text ?? "") + message;
    this.#outputs.set(filePath, { file, text });
  }

  /** @param {string} [file] */
  markFailed(file) {
    if (file) {
      this.#failedPaths.add(path.resolve(file));
    }
  }

  /** @param {string} file */
  discard(file) {
    this.#outputs.delete(path.resolve(file));
  }

  failed() {
    return [...this.#outputs].filter(([filePath]) => this.#failedPaths.has(filePath)).map(([, output]) => output);
  }
}

/** Compares the time each test file's process took with the time its tests took. */
class FileTimings {
  /** @type {Map<string, number>} */
  #processMs = new Map();
  /** @type {Map<string, number>} */
  #testsMs = new Map();

  /** @param {NodeTestEvent} event */
  add(event) {
    if (isSummaryEvent(event) && event.data.file) {
      this.#testsMs.set(path.resolve(event.data.file), event.data.duration_ms);
    }
    else if (event.type === "test:complete") {
      const data = /** @type {NodeTestFailEvent["data"]} */ (event.data);
      if (isWholeFile(data)) {
        this.#processMs.set(path.resolve(/** @type {string} */ (data.file)), data.details?.duration_ms ?? 0);
      }
    }
  }

  /**
   * Estimates what running the files in a single process, one after the other, would save:
   * all but the shortest start. 0 without a process per file.
   * @param {number} durationMs of the whole run
   */
  singleProcessSavingMs(durationMs) {
    let testsMs = 0;
    let startMs = Infinity;
    for (const [file, processMs] of this.#processMs) {
      const fileTestsMs = this.#testsMs.get(file) ?? 0;
      testsMs += fileTestsMs;
      startMs = Math.min(startMs, processMs - fileTestsMs);
    }

    return Math.max(0, durationMs - testsMs - startMs);
  }
}

/**
 * Starts on a new line: a test may have written to stdout without ending its own.
 * @param {object} event
 */
function eventLine(event) {
  return `\n${JSON.stringify(event)}\n`;
}

/** @param {FileOutputs} outputs */
function outputLines(outputs) {
  return outputs.failed().map((output) => eventLine({ type: OUTPUT_EVENT, ...output }));
}

/** @param {NodeTestSummaryEvent["data"]} data */
function summaryLine({ counts, duration_ms: durationMs }) {
  return eventLine({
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
  });
}

/**
 * node:test emits a "test:summary" per file plus one aggregate at the end,
 * the only one without a "file". `node <file>`, without --test, has no aggregate.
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
  const failFast = process.env[FAIL_FAST_ENV] === "1";
  const outputs = new FileOutputs();
  const timings = new FileTimings();
  /** @type {NodeTestSummaryEvent["data"] | undefined} */
  let summary;

  for await (const event of source) {
    timings.add(event);
    if (isOutputEvent(event)) {
      outputs.add(event.data);
    }
    else if ((isFailEvent(event) || (failFast && isEarlyFailEvent(event))) && isReportedFailure(event.data)) {
      const { name, file, details } = event.data;
      outputs.markFailed(file);
      yield eventLine({ type: FAIL_EVENT, name, durationMs: details?.duration_ms ?? 0, error: pickError(details?.error) });
      if (failFast) {
        yield* outputLines(outputs);
        yield BAIL_LINE; // Last: sumlyzer kills this process when it reads it.
        return;
      }
    }
    else if (isSummaryEvent(event)) {
      const { file, success } = event.data;
      if (isAggregateSummary(event.data) || !summary) {
        summary = event.data;
      }
      if (success && file) {
        outputs.discard(file);
      }
      else {
        // The failing test itself may come from a helper: its "file" isn't the test file's.
        outputs.markFailed(file);
      }
    }
  }

  if (summary) {
    yield summaryLine(summary);
    const savingMs = timings.singleProcessSavingMs(summary.duration_ms);
    if (savingMs > 0) {
      yield eventLine({ type: ISOLATION_EVENT, savingMs });
    }
  }
  yield* outputLines(outputs);
}
