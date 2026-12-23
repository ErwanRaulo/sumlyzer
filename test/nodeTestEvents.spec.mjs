import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { parseReporterEvents } from "../src/runners/nodeTestEvents.mjs";

function jsonLine(obj) {
  return `${JSON.stringify(obj)}\n`;
}

describe("parseReporterEvents", () => {
  it("extracts counts and failing tests from our own JSON event lines", () => {
    const output =
      jsonLine({ type: "test:fail", name: "some assertion", durationMs: 4.2, error: { message: "boom", stack: "Error: boom" } }) +
      jsonLine({ type: "test:fail", name: "another assertion", durationMs: 1.1, error: { message: "bang", stack: "Error: bang" } }) +
      jsonLine({ type: "test:summary", counts: { tests: 4, pass: 2, fail: 2, skip: 0, todo: 0, cancelled: 0 }, durationMs: 88 });

    const { counts, failures } = parseReporterEvents(output);

    assert.deepEqual(counts, { tests: 4, pass: 2, fail: 2, skip: 0, todo: 0, cancelled: 0, durationMs: 88 });
    assert.deepEqual(failures.map((failure) => failure.name), ["some assertion", "another assertion"]);
  });

  it("adds up the counts of a script running node --test several times", () => {
    const summary = { type: "test:summary", counts: { tests: 3, pass: 1, fail: 1, skip: 1, todo: 0, cancelled: 0 }, durationMs: 10 };

    const { counts } = parseReporterEvents(jsonLine(summary) + jsonLine(summary));

    assert.deepEqual(counts, { tests: 6, pass: 2, fail: 2, skip: 2, todo: 0, cancelled: 0, durationMs: 20 });
  });

  it("returns null counts when no summary event is present (workspace didn't run node:test)", () => {
    const { counts, failures } = parseReporterEvents("custom reporter output, no parseable counts here\n");

    assert.equal(counts, null);
    assert.deepEqual(failures, []);
  });

  it("ignores npm noise and other non-JSON lines interleaved with our events", () => {
    const output =
      'npm warn Unknown env config "allow-git".\n' +
      "> pkg@1.0.0 test\n" +
      jsonLine({ type: "test:summary", counts: { tests: 1, pass: 1, fail: 0, skip: 0, todo: 0, cancelled: 0 }, durationMs: 5 });

    const { counts } = parseReporterEvents(output);

    assert.deepEqual(counts, { tests: 1, pass: 1, fail: 0, skip: 0, todo: 0, cancelled: 0, durationMs: 5 });
  });
});
