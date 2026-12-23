import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { GitDiffError } from "../src/errors.mjs";
import { getChangedFiles, resolveDefaultRef } from "../src/git.mjs";
import { git, commitAll, withTempDir } from "./gitTestHelpers.mjs";

// Runs fn(dir, baseline) against a fresh repo with a single "baseline" commit,
// cleaning the repo up afterward.
async function withGitRepo(fn) {
  return withTempDir("sumlyzer-changed-unit-", async (dir) => {
    await git(["init", "-q"], dir);
    await writeFile(path.join(dir, "file.txt"), "baseline\n");
    await commitAll(dir, "baseline");
    const { stdout: baseline } = await git(["rev-parse", "HEAD"], dir);

    return fn(dir, baseline.trim());
  });
}

describe("getChangedFiles", () => {
  it("throws a GitDiffError when the cwd isn't a git repository", async () => {
    await withTempDir("sumlyzer-changed-unit-", (dir) => {
      assert.throws(() => getChangedFiles(dir, "HEAD"), GitDiffError);
    });
  });

  it("lists files changed since the given ref", async () => {
    await withGitRepo(async (dir, baseline) => {
      await writeFile(path.join(dir, "file.txt"), "changed\n");

      assert.deepEqual(getChangedFiles(dir, baseline), ["file.txt"]);
    });
  });

  it("lists only the project's files, relative to it, from a subdirectory of the repository", async () => {
    await withGitRepo(async (dir) => {
      const project = path.join(dir, "project");
      await mkdir(project);
      await writeFile(path.join(project, "tracked.txt"), "baseline\n");
      await commitAll(dir, "add the project");
      await writeFile(path.join(dir, "file.txt"), "changed\n");
      await writeFile(path.join(project, "tracked.txt"), "changed\n");
      await writeFile(path.join(project, "untracked.txt"), "new\n");

      assert.deepEqual(getChangedFiles(project, "HEAD"), ["tracked.txt", "untracked.txt"]);
    });
  });

  it("lists both the old and the new path of a moved file", async () => {
    await withGitRepo(async (dir) => {
      await git(["mv", "file.txt", "moved.txt"], dir);

      assert.deepEqual(getChangedFiles(dir, "HEAD"), ["file.txt", "moved.txt"]);
    });
  });

  it("never lets a ref be parsed as a git option", async () => {
    await withGitRepo(async (dir) => {
      const injected = path.join(dir, "injected.txt");

      assert.throws(() => getChangedFiles(dir, `--output=${injected}`), GitDiffError);
      await assert.rejects(access(injected), { code: "ENOENT" });
    });
  });

  it("never lets a ref be parsed as a pathspec", async () => {
    await withGitRepo(async (dir) => {
      assert.throws(() => getChangedFiles(dir, "file.txt"), GitDiffError);
    });
  });
});

describe("resolveDefaultRef", () => {
  it("resolves to HEAD when the working tree has uncommitted changes", async () => {
    await withGitRepo(async (dir) => {
      await writeFile(path.join(dir, "file.txt"), "dirty\n");

      const result = resolveDefaultRef(dir);

      assert.deepEqual(result, { ref: "HEAD", label: "HEAD", reason: "uncommitted changes" });
    });
  });

  it("ignores uncommitted changes outside the project", async () => {
    await withGitRepo(async (dir) => {
      const project = path.join(dir, "project");
      await mkdir(project);
      await writeFile(path.join(project, "index.mjs"), "");
      await commitAll(dir, "add the project");
      await writeFile(path.join(dir, "file.txt"), "dirty\n");

      assert.equal(resolveDefaultRef(project).reason, "no upstream configured");
    });
  });

  it("resolves to HEAD when the tree is clean and no upstream is configured", async () => {
    await withGitRepo(async (dir) => {
      const result = resolveDefaultRef(dir);

      assert.deepEqual(result, { ref: "HEAD", label: "HEAD", reason: "no upstream configured" });
    });
  });

  it("resolves to the merge-base with the upstream when the tree is clean", async () => {
    await withGitRepo(async (dir, baseline) => {
      // Stand in for a real remote-tracking branch: any ref name works for @{u} resolution.
      await git(["branch", "origin/main"], dir);
      await git(["branch", "--set-upstream-to=origin/main"], dir);
      await writeFile(path.join(dir, "file.txt"), "ahead\n");
      await commitAll(dir, "ahead of upstream");

      const result = resolveDefaultRef(dir);

      assert.equal(result.ref, baseline);
      assert.equal(result.reason, "no local changes");
      assert.match(result.label, /origin\/main/);
    });
  });
});
