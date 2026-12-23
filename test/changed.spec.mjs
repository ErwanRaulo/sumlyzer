import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { selectChangedWorkspaces, selectAffectedWorkspaces } from "../src/changed.mjs";
import { buildDependentsGraph } from "../src/graph.mjs";

const WORKSPACES = ["workspaces/app-a", "workspaces/app-b"];

describe("selectChangedWorkspaces", () => {
  it("attributes a changed file to its owning workspace", () => {
    const { workspaces, rootChangeFiles } = selectChangedWorkspaces(WORKSPACES, ["workspaces/app-a/test/index.spec.mjs"]);

    assert.deepEqual([...workspaces], ["workspaces/app-a"]);
    assert.deepEqual(rootChangeFiles, []);
  });

  it("attributes changes across multiple workspaces", () => {
    const { workspaces } = selectChangedWorkspaces(WORKSPACES, [
      "workspaces/app-a/src/index.mjs",
      "workspaces/app-b/src/index.mjs"
    ]);

    assert.deepEqual([...workspaces].sort(), ["workspaces/app-a", "workspaces/app-b"]);
  });

  it("does not attribute a change to an unrelated workspace", () => {
    const { workspaces } = selectChangedWorkspaces(WORKSPACES, ["workspaces/app-a/src/index.mjs"]);

    assert.equal(workspaces.has("workspaces/app-b"), false);
  });

  it("does not confuse a workspace with another sharing its name prefix", () => {
    const { workspaces, rootChangeFiles } = selectChangedWorkspaces(WORKSPACES, ["workspaces/app-a-extra/index.mjs"]);

    assert.equal(workspaces.size, 0);
    assert.deepEqual(rootChangeFiles, ["workspaces/app-a-extra/index.mjs"]);
  });

  it("reports a file outside every workspace as a root change", () => {
    const { workspaces, rootChangeFiles } = selectChangedWorkspaces(WORKSPACES, ["package.json"]);

    assert.equal(workspaces.size, 0);
    assert.deepEqual(rootChangeFiles, ["package.json"]);
  });

  it("resolves a nested workspace to its innermost match", () => {
    const nested = ["workspaces/app-a", "workspaces/app-a/nested"];
    const { workspaces } = selectChangedWorkspaces(nested, ["workspaces/app-a/nested/src/index.mjs"]);

    assert.deepEqual([...workspaces], ["workspaces/app-a/nested"]);
  });
});

describe("selectAffectedWorkspaces", () => {
  const workspaces = [
    { path: "lib", name: "lib", dir: "/project/lib", pkg: { name: "lib" } },
    { path: "app", name: "app", dir: "/project/app", pkg: { name: "app", dependencies: { lib: "*" } } }
  ];
  const project = { root: "/project", workspaces, dependents: buildDependentsGraph(workspaces) };

  it("returns the changed workspace, its dependents and the root-level changes", () => {
    const selection = selectAffectedWorkspaces({ project, candidates: workspaces, changedFiles: ["lib/index.mjs", "file.txt"] });

    assert.deepEqual(selection, {
      hasChanges: true,
      rootChangeFiles: ["file.txt"],
      affected: workspaces,
      dependents: ["app"]
    });
  });

  it("reports no changes when no file changed", () => {
    const selection = selectAffectedWorkspaces({ project, candidates: workspaces, changedFiles: [] });

    assert.deepEqual(selection, { hasChanges: false, rootChangeFiles: [], affected: [], dependents: [] });
  });
});
