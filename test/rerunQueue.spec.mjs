import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { RerunQueue } from "../src/rerunQueue.mjs";

const DEBOUNCE_MS = 20;
const SETTLE_MS = 100;
const QUIET_MS = 300;

/**
 * Processes changes to "a" and "b" until nothing happens for a while.
 * `onRun(index, add)` stands in for the scripts, index 0 being the first run.
 */
async function processUntilQuiet({ onRun = () => {}, edits = () => {}, affected = (changed) => changed }) {
  const controller = new AbortController();
  const queue = new RerunQueue({ signal: controller.signal, debounceMs: DEBOUNCE_MS, settleMs: SETTLE_MS });
  const add = (wsPath, file, modifiedAt = Date.now()) => queue.add(wsPath, file, modifiedAt);
  const reruns = [];
  const generated = [];
  let running = 0;
  let maxRunning = 0;
  let index = 0;

  async function run() {
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    await onRun(index++, add);
    await delay(5);
    running -= 1;
  }

  const done = queue.process({
    wsPaths: ["a", "b"],
    firstRun: run,
    selectAffected: affected,
    rerun: (changed) => {
      reruns.push([...changed]);
      return run();
    },
    onGenerated: (files) => generated.push(files)
  });

  await delay(DEBOUNCE_MS + SETTLE_MS + 30);
  await edits(add);
  let seen;
  do {
    seen = reruns.length;
    await delay(QUIET_MS);
  } while (reruns.length !== seen);
  controller.abort();
  await done;

  return { reruns, generated, maxRunning };
}

describe("RerunQueue", () => {
  it("batches the changes made close together", async () => {
    const { reruns } = await processUntilQuiet({
      edits: (add) => {
        add("a", "a/1.mjs");
        add("a", "a/2.mjs");
        add("b", "b/1.mjs");
      }
    });

    assert.deepEqual(reruns, [["a", "b"]]);
  });

  it("queues the changes made during a run, one run at a time", async () => {
    const { reruns, maxRunning } = await processUntilQuiet({
      edits: (add) => add("a", "a/1.mjs"),
      onRun: (index, add) => {
        if (index === 1) {
          add("a", "a/1.mjs");
          add("b", "b/1.mjs");
        }
      }
    });

    assert.deepEqual(reruns, [["a"], ["a", "b"]]);
    assert.equal(maxRunning, 1);
  });

  it("ignores the files a script already wrote during the first run", async () => {
    const { reruns, generated } = await processUntilQuiet({
      edits: (add) => add("a", "a/1.mjs"),
      onRun: (index, add) => add("a", "a/output.txt")
    });

    assert.deepEqual(reruns, [["a"]]);
    assert.deepEqual(generated, []);
  });

  it("stops re-running a script that writes a new file on every run, and says so", async () => {
    const { reruns, generated } = await processUntilQuiet({
      edits: (add) => add("a", "a/1.mjs"),
      onRun: (index, add) => add("a", `a/output-${index}.txt`)
    });

    assert.deepEqual(reruns, [["a"], ["a"], ["a"]]);
    assert.deepEqual(generated, [["a/output-3.txt"]]);
  });

  it("takes an edit made between two runs into account, even for a generated file", async () => {
    const { reruns } = await processUntilQuiet({
      edits: (add) => add("a", "a/output.txt"),
      onRun: (index, add) => {
        if (index === 0) {
          add("a", "a/output.txt");
        }
      }
    });

    assert.deepEqual(reruns, [["a"]]);
  });

  it("tells an edit made just after a run from a late notification of its writes", async () => {
    const { reruns } = await processUntilQuiet({
      onRun: (index, add) => {
        if (index === 0) {
          const writtenAt = Date.now();
          // Within the settle time, but well after the run ends: Windows timers are ~15 ms apart.
          setTimeout(() => {
            add("a", "a/output.txt", writtenAt);
            add("b", "b/1.mjs");
          }, 60);
        }
      }
    });

    assert.deepEqual(reruns, [["b"]]);
  });

  it("doesn't run anything when no workspace is affected", async () => {
    const { reruns } = await processUntilQuiet({ edits: (add) => add("a", "a/1.mjs"), affected: () => new Set() });

    assert.deepEqual(reruns, []);
  });

  it("rejects when a run fails", async () => {
    const queue = new RerunQueue({ signal: new AbortController().signal, debounceMs: 1, settleMs: 1 });
    const failure = new Error("could not launch");
    const done = queue.process({
      wsPaths: [],
      firstRun: async () => {
        queue.add("a", "a/1.mjs", Date.now());
      },
      selectAffected: (changed) => changed,
      rerun: () => Promise.reject(failure),
      onGenerated: () => {}
    });

    await assert.rejects(done, failure);
  });
});
