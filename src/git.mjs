import { spawnSync } from "node:child_process";

import { GitDiffError } from "./errors.mjs";

/**
 * @param {string} root
 * @param {string[]} args
 * @param {string} ref
 */
function runGit(root, args, ref) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });

  if (result.error) {
    throw new GitDiffError(ref, result.error.message);
  }
  if (result.status !== 0) {
    throw new GitDiffError(ref, result.stderr.trim() || `git exited with code ${result.status}`);
  }

  return result.stdout;
}

/**
 * @param {string} root
 * @param {string[]} args
 */
function tryGit(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return !result.error && result.status === 0 ? result.stdout.trim() : null;
}

/**
 * Relative to `root`, which may be a subdirectory of the repository.
 * @param {string} root
 * @param {string} ref
 */
export function getChangedFiles(root, ref) {
  // -z: git quotes and escapes non-ASCII paths otherwise.
  // --no-renames: a moved file is a change for the workspace it left too.
  // The ref can't be read as an option (--end-of-options) or a pathspec (--).
  const tracked = runGit(root, ["diff", "--name-only", "--relative", "--no-renames", "-z", "--end-of-options", ref, "--"], ref);
  const untracked = runGit(root, ["ls-files", "--others", "--exclude-standard", "-z"], ref);

  return [...new Set(`${tracked}${untracked}`.split("\0").filter(Boolean))];
}

/**
 * @typedef {object} ChangedRef
 * @property {string} ref what git diffs against
 * @property {string} label how it's shown
 * @property {string | null} reason why it was picked, when auto-detected
 */

/**
 * @param {string} root
 * @returns {ChangedRef}
 */
export function resolveDefaultRef(root) {
  // "-- .": changes elsewhere in the repository don't make the project dirty.
  const isDirty = runGit(root, ["status", "--porcelain", "--", "."], "auto-detected") !== "";
  if (isDirty) {
    return { ref: "HEAD", label: "HEAD", reason: "uncommitted changes" };
  }

  const upstream = tryGit(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  if (!upstream) {
    return { ref: "HEAD", label: "HEAD", reason: "no upstream configured" };
  }

  const mergeBase = tryGit(root, ["merge-base", upstream, "HEAD"]);
  if (mergeBase) {
    return { ref: mergeBase, label: `merge-base with "${upstream}"`, reason: "no local changes" };
  }

  return { ref: upstream, label: upstream, reason: "no merge-base found" };
}

/**
 * @param {string} root
 * @param {string} [explicitRef]
 * @returns {ChangedRef & { autoDetected: boolean }}
 */
export function resolveChangedRef(root, explicitRef) {
  return explicitRef
    ? { ref: explicitRef, label: explicitRef, reason: null, autoDetected: false }
    : { ...resolveDefaultRef(root), autoDetected: true };
}
