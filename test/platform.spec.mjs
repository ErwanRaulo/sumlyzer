import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { posix, windows } from "../src/platform.mjs";

describe("Platform.withPath", () => {
  it("sets PATH on POSIX, where variable names are case-sensitive", () => {
    assert.deepEqual(posix.withPath({ PATH: "/usr/bin", Path: "kept" }, "/bin"), { PATH: "/bin", Path: "kept" });
  });

  it("replaces Windows' own \"Path\" key instead of adding a second PATH entry", () => {
    const env = windows.withPath({ Path: "C:\\Windows", HOME: "x" }, "C:\\bin");

    assert.deepEqual(env, { Path: "C:\\bin", HOME: "x" });
  });

  it("collapses every case variant into one entry on Windows", () => {
    const env = windows.withPath({ PATH: "a", Path: "b", path: "c" }, "C:\\bin");

    assert.deepEqual(Object.keys(env).filter((key) => key.toUpperCase() === "PATH"), ["PATH"]);
    assert.equal(env.PATH, "C:\\bin");
  });

  it("adds Path on Windows when the environment has none", () => {
    assert.deepEqual(windows.withPath({}, "C:\\bin"), { Path: "C:\\bin" });
  });

  it("does not mutate the given environment", () => {
    const env = { Path: "C:\\Windows" };
    windows.withPath(env, "C:\\bin");

    assert.deepEqual(env, { Path: "C:\\Windows" });
  });
});
