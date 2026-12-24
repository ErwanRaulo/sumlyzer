import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { adviseSingleProcess } from "../src/advice.mjs";

function result({ name = "ws", passed = true, counts = { durationMs: 1000 }, isolationSavingMs }) {
  return { workspace: { name }, passed, counts, isolationSavingMs };
}

describe("adviseSingleProcess", () => {
  it("keeps the workspaces that would save at least a third of their test time", () => {
    const advised = adviseSingleProcess([
      result({ name: "slow-start", isolationSavingMs: 800 }),
      result({ name: "slow-tests", isolationSavingMs: 100 }),
      result({ name: "tiny", counts: { durationMs: 60 }, isolationSavingMs: 50 }),
      result({ name: "no-process-per-file", isolationSavingMs: 0 })
    ]);

    assert.deepEqual(advised, [{ workspace: { name: "slow-start" }, durationMs: 1000, estimatedMs: 200 }]);
  });

  it("leaves out the workspaces that failed or have no counts", () => {
    const advised = adviseSingleProcess([
      result({ passed: false, isolationSavingMs: 800 }),
      result({ counts: null, isolationSavingMs: 0 })
    ]);

    assert.deepEqual(advised, []);
  });
});
