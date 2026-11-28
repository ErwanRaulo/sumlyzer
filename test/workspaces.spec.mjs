import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { findOwningWorkspace } from "../src/workspaces.mjs";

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
