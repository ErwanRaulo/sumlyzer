import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDependentsGraph, expandWithDependents } from "../src/graph.mjs";

function workspace(wsPath, pkg) {
  return { path: wsPath, name: wsPath, dir: `/root/${wsPath}`, pkg };
}

describe("buildDependentsGraph", () => {
  it("maps a workspace to the other workspaces that depend on it", () => {
    const graph = buildDependentsGraph([
      workspace("workspaces/base", { name: "base" }),
      workspace("workspaces/mid", { name: "mid", dependencies: { base: "*" } }),
      workspace("workspaces/top", { name: "top", devDependencies: { mid: "*" } })
    ]);

    assert.deepEqual([...graph.get("workspaces/base")], ["workspaces/mid"]);
    assert.deepEqual([...graph.get("workspaces/mid")], ["workspaces/top"]);
    assert.deepEqual([...graph.get("workspaces/top")], []);
  });

  it("follows peerDependencies and optionalDependencies too", () => {
    const graph = buildDependentsGraph([
      workspace("workspaces/base", { name: "base" }),
      workspace("workspaces/plugin", { name: "plugin", peerDependencies: { base: "*" } }),
      workspace("workspaces/app", { name: "app", optionalDependencies: { base: "*" } })
    ]);

    assert.deepEqual([...graph.get("workspaces/base")], ["workspaces/plugin", "workspaces/app"]);
  });

  it("ignores dependencies that aren't other workspaces, and self-references", () => {
    const graph = buildDependentsGraph([workspace("workspaces/base", { name: "base", dependencies: { lodash: "^4.0.0", base: "*" } })]);

    assert.deepEqual([...graph.get("workspaces/base")], []);
  });

  it("keeps a workspace without a package.json as a node with no dependents", () => {
    const graph = buildDependentsGraph([workspace("workspaces/empty", null)]);

    assert.deepEqual([...graph.get("workspaces/empty")], []);
  });
});

describe("expandWithDependents", () => {
  it("returns the transitive closure of dependents", () => {
    const graph = new Map([
      ["a", new Set(["b"])],
      ["b", new Set(["c"])],
      ["c", new Set()]
    ]);

    assert.deepEqual([...expandWithDependents(["a"], graph)].sort(), ["a", "b", "c"]);
  });

  it("doesn't loop forever on a dependency cycle", () => {
    const graph = new Map([
      ["a", new Set(["b"])],
      ["b", new Set(["a"])]
    ]);

    assert.deepEqual([...expandWithDependents(["a"], graph)].sort(), ["a", "b"]);
  });

  it("returns just the changed workspace when nothing depends on it", () => {
    const graph = new Map([["a", new Set()]]);

    assert.deepEqual([...expandWithDependents(["a"], graph)], ["a"]);
  });
});
