import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { FAIL_FAST_ENV } from "../src/runners/nodeTestEvents.mjs";
import nodeTestReporter from "../src/runners/nodeTestReporter.mjs";

async function* fakeSource(events) {
  for (const event of events) {
    yield event;
  }
}

async function collectLines(events) {
  const lines = [];
  for await (const line of nodeTestReporter(fakeSource(events))) {
    lines.push(JSON.parse(line));
  }
  return lines;
}

describe("nodeTestReporter (the node:test custom reporter itself)", () => {
  it("turns a test:fail event into a JSON line, picking the error's message/stack explicitly", async () => {
    const error = new Error("expected 2 to equal 3");
    const lines = await collectLines([
      { type: "test:fail", data: { name: "some assertion", details: { duration_ms: 4.2, error } } }
    ]);

    assert.deepEqual(lines, [{
      type: "test:fail",
      name: "some assertion",
      durationMs: 4.2,
      error: { message: "expected 2 to equal 3", stack: error.stack }
    }]);
  });

  it("prefers the cause's stack (with file:line) over the wrapper error's own frameless stack", async () => {
    const cause = new Error("2 !== 3");
    const wrapper = new Error("Expected values to be strictly equal");
    wrapper.stack = "Error [ERR_TEST_FAILURE]: Expected values to be strictly equal";
    wrapper.cause = cause;

    const lines = await collectLines([
      { type: "test:fail", data: { name: "some assertion", details: { duration_ms: 4.2, error: wrapper } } }
    ]);

    assert.equal(lines[0].error.stack, cause.stack);
  });

  it("falls back to String(error) when the failure's error has no message", async () => {
    const lines = await collectLines([
      { type: "test:fail", data: { name: "weird failure", details: { duration_ms: 0, error: "not an Error instance" } } }
    ]);

    assert.equal(lines[0].error.message, "not an Error instance");
    assert.equal(lines[0].error.stack, null);
  });

  it("reports no error when the failure event carries none", async () => {
    const lines = await collectLines([
      { type: "test:fail", data: { name: "no error attached", details: {} } }
    ]);

    assert.equal(lines[0].error, null);
    assert.equal(lines[0].durationMs, 0);
  });

  it("only emits the aggregate test:summary (the one without a file), skipping per-file summaries", async () => {
    const lines = await collectLines([
      { type: "test:summary", data: { file: "/repo/test/a.spec.mjs", counts: { tests: 1, passed: 1, failed: 0, skipped: 0, todo: 0, cancelled: 0 }, duration_ms: 1 } },
      { type: "test:summary", data: { file: undefined, counts: { tests: 4, passed: 2, failed: 2, skipped: 0, todo: 0, cancelled: 0 }, duration_ms: 88 } }
    ]);

    assert.deepEqual(lines, [{
      type: "test:summary",
      counts: { tests: 4, pass: 2, fail: 2, skip: 0, todo: 0, cancelled: 0 },
      durationMs: 88
    }]);
  });

  it("falls back to the file's own summary with `node <file>`, which has no aggregate", async () => {
    const lines = await collectLines([
      { type: "test:summary", data: { file: "/repo/a.mjs", success: true, counts: { tests: 1, passed: 1, failed: 0, skipped: 0, todo: 0, cancelled: 0 }, duration_ms: 1 } }
    ]);

    assert.equal(lines[0].counts.tests, 1);
  });

  it("skips the failures of todo tests and the ones suites repeat", async () => {
    const lines = await collectLines([
      { type: "test:fail", data: { name: "todo", todo: true, details: { error: new Error("x") } } },
      { type: "test:fail", data: { name: "todo with a reason", todo: "later", details: { error: new Error("x") } } },
      { type: "test:fail", data: { name: "suite", details: { error: Object.assign(new Error("1 subtest failed"), { failureType: "subtestsFailed" }) } } },
      { type: "test:fail", data: { name: "test", todo: false, details: { error: Object.assign(new Error("x"), { failureType: "testCodeFailure" }) } } }
    ]);

    assert.deepEqual(lines.map((line) => line.name), ["test"]);
  });

  it("reports what the failing files printed, not the passing ones", async () => {
    const summary = { counts: {}, duration_ms: 1 };
    const lines = await collectLines([
      { type: "test:stdout", data: { file: "ok.mjs", message: "fine\n" } },
      { type: "test:stdout", data: { file: "ko.mjs", message: "one\n" } },
      { type: "test:stderr", data: { file: "ko.mjs", message: "two\n" } },
      { type: "test:summary", data: { file: path.resolve("ok.mjs"), success: true, ...summary } },
      { type: "test:fail", data: { name: "from a helper", file: path.resolve("helper.mjs"), details: {} } },
      { type: "test:summary", data: { file: path.resolve("ko.mjs"), success: false, ...summary } }
    ]);

    assert.deepEqual(lines.filter((line) => line.type === "test:output"), [{ type: "test:output", file: "ko.mjs", text: "one\ntwo\n" }]);
  });

  describe("with --ff", () => {
    before(() => { process.env[FAIL_FAST_ENV] = "1"; });
    after(() => { delete process.env[FAIL_FAST_ENV]; });

    it("reports a failure as soon as the test completes, then gives up", async () => {
      const failure = { name: "ko", file: path.resolve("ko.mjs"), details: { passed: false, duration_ms: 1, error: new Error("x") } };
      const lines = await collectLines([
        { type: "test:stdout", data: { file: "ko.mjs", message: "hello\n" } },
        { type: "test:complete", data: { name: "ok", details: { passed: true } } },
        { type: "test:complete", data: failure },
        { type: "test:fail", data: failure }
      ]);

      assert.deepEqual(lines.map((line) => line.type), ["test:fail", "test:output", "test:bail"]);
      assert.equal(lines[0].name, "ko");
    });

    it("waits for what a crashing file printed", async () => {
      const crash = { name: "ko.mjs", file: path.resolve("ko.mjs"), details: { passed: false, error: new Error("test failed") } };
      const lines = await collectLines([
        { type: "test:complete", data: crash },
        { type: "test:stderr", data: { file: "ko.mjs", message: "SyntaxError\n" } },
        { type: "test:fail", data: crash }
      ]);

      assert.equal(lines.find((line) => line.type === "test:output").text, "SyntaxError\n");
    });

    it("goes on after a failing todo test", async () => {
      const lines = await collectLines([
        { type: "test:complete", data: { name: "todo", todo: true, details: { passed: false, error: new Error("x") } } }
      ]);

      assert.deepEqual(lines, []);
    });
  });

  describe("estimates what a single process would save", () => {
    const counts = {};
    const fileEvents = (name, { processMs, testsMs }) => [
      { type: "test:summary", data: { file: path.resolve(name), success: true, counts, duration_ms: testsMs } },
      { type: "test:complete", data: { name, file: path.resolve(name), details: { passed: true, duration_ms: processMs } } }
    ];
    const savingOf = (lines) => lines.find((line) => line.type === "test:isolation")?.savingMs;

    it("counts every start but the shortest", async () => {
      const lines = await collectLines([
        ...fileEvents("a.mjs", { processMs: 110, testsMs: 10 }),
        ...fileEvents("b.mjs", { processMs: 130, testsMs: 10 }),
        { type: "test:summary", data: { counts, duration_ms: 240 } }
      ]);

      assert.equal(savingOf(lines), 120);
    });

    it("says nothing when running the files in parallel is faster", async () => {
      const lines = await collectLines([
        ...fileEvents("a.mjs", { processMs: 1040, testsMs: 1000 }),
        ...fileEvents("b.mjs", { processMs: 1040, testsMs: 1000 }),
        { type: "test:summary", data: { counts, duration_ms: 1050 } }
      ]);

      assert.equal(savingOf(lines), undefined);
    });

    it("says nothing when the files already share a process", async () => {
      const lines = await collectLines([
        { type: "test:complete", data: { name: "a", file: path.resolve("a.mjs"), details: { passed: true, duration_ms: 5 } } },
        { type: "test:summary", data: { counts, duration_ms: 50 } }
      ]);

      assert.equal(savingOf(lines), undefined);
    });
  });

  it("ignores event types we don't care about", async () => {
    const lines = await collectLines([
      { type: "test:pass", data: { name: "irrelevant" } },
      { type: "test:start", data: {} },
      { type: "test:diagnostic", data: {} }
    ]);

    assert.deepEqual(lines, []);
  });
});
