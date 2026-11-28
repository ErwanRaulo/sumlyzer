import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { findOwningWorkspace, selectRunnable, workspaceName } from "../src/workspaces.mjs";

describe("workspaceName", () => {
  it("strips the workspaces/ prefix", () => {
    assert.equal(workspaceName("workspaces/utils"), "utils");
  });

  it("leaves paths without the prefix untouched", () => {
    assert.equal(workspaceName("packages/utils"), "packages/utils");
  });

  it("handles unexpected paths", () => {
    assert.equal(workspaceName(undefined), "");
    assert.equal(workspaceName(null), "");
    assert.equal(workspaceName(""), "");
  });
});

describe("findOwningWorkspace", () => {
  it("returns the workspace containing the file", () => {
    assert.equal(findOwningWorkspace(["workspaces/a", "workspaces/b"], "workspaces/b/src/index.mjs"), "workspaces/b");
  });

  it("matches the workspace directory itself", () => {
    assert.equal(findOwningWorkspace(["workspaces/a"], "workspaces/a"), "workspaces/a");
  });

  it("picks the innermost workspace whatever the order of the paths", () => {
    const file = "packages/a/nested/index.mjs";

    assert.equal(findOwningWorkspace(["packages/a", "packages/a/nested"], file), "packages/a/nested");
    assert.equal(findOwningWorkspace(["packages/a/nested", "packages/a"], file), "packages/a/nested");
  });

  it("doesn't match a sibling sharing a name prefix", () => {
    assert.equal(findOwningWorkspace(["workspaces/app"], "workspaces/app-b/index.mjs"), undefined);
  });

  it("returns undefined for a file outside every workspace", () => {
    assert.equal(findOwningWorkspace(["workspaces/a"], "README.md"), undefined);
  });
});

describe("selectRunnable", () => {
  function workspace(name, scripts) {
    return { path: `workspaces/${name}`, name, dir: `/root/workspaces/${name}`, pkg: scripts === undefined ? null : { name, scripts } };
  }

  it("keeps the workspaces with the script, with their pre/post phases around it", () => {
    const { runnable } = selectRunnable([workspace("a", { pretest: "echo pre", test: "node --test", build: "tsc" })], "test");

    assert.deepEqual(runnable.map((ws) => ws.phases), [[
      { event: "pretest", command: "echo pre" },
      { event: "test", command: "node --test", isMain: true }
    ]]);
  });

  it("drops the workspaces without the script or without a package.json", () => {
    const { runnable, ownReporterConflicts } = selectRunnable([workspace("a", { build: "tsc" }), workspace("b")], "test");

    assert.deepEqual(runnable, []);
    assert.deepEqual(ownReporterConflicts, []);
  });

  it("sets aside the workspaces whose script sets its own --test-reporter", () => {
    const { runnable, ownReporterConflicts } = selectRunnable([workspace("a", { test: "node --test --test-reporter=spec" })], "test");

    assert.deepEqual(runnable, []);
    assert.deepEqual(ownReporterConflicts.map((ws) => ws.name), ["a"]);
  });

  it("doesn't mutate the workspaces it's given", () => {
    const original = workspace("a", { test: "node --test" });

    const { runnable: [selected] } = selectRunnable([original], "test");

    assert.notEqual(selected, original);
    assert.equal("phases" in original, false);
  });
});
