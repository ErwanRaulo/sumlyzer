import { spawnSync } from "node:child_process";

import { GitDiffError } from "./errors.mjs";
import { expandWithDependents } from "./graph.mjs";
import { findOwningWorkspace } from "./workspaces.mjs";

/**
 * @param {string} root
 * @param {string[]} args
 * @param {string} ref
 * @returns {string[]} the output's non-empty lines
 */
function runGit(root, args, ref) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });

  if (result.error) {
    throw new GitDiffError(ref, result.error.message);
  }
  if (result.status !== 0) {
    throw new GitDiffError(ref, result.stderr.trim() || `git exited with code ${result.status}`);
  }

  return result.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

/**
 * @param {string} root
 * @param {string[]} args
 * @returns {string | null} the trimmed output, null if git failed
 */
function tryGit(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return !result.error && result.status === 0 ? result.stdout.trim() : null;
}

/**
 * @param {string} root
 * @param {string} ref
 * @returns {string[]}
 */
export function getChangedFiles(root, ref) {
  // The ref can't be read as an option (--end-of-options) or a pathspec (--).
  const tracked = runGit(root, ["diff", "--name-only", "--end-of-options", ref, "--"], ref);
  const untracked = runGit(root, ["ls-files", "--others", "--exclude-standard"], ref);

  return [...new Set([...tracked, ...untracked])];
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
  const dirty = runGit(root, ["status", "--porcelain"], "auto-detected");
  if (dirty.length > 0) {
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
 * Files outside every workspace are root changes.
 * @param {string[]} resolvedWorkspaces
 * @param {string[]} changedFiles
 */
export function selectChangedWorkspaces(resolvedWorkspaces, changedFiles) {
  /** @type {Set<string>} */
  const workspaces = new Set();
  /** @type {string[]} */
  const rootChangeFiles = [];

  for (const file of changedFiles) {
    const owner = findOwningWorkspace(resolvedWorkspaces, file);
    if (owner) {
      workspaces.add(owner);
    }
    else {
      rootChangeFiles.push(file);
    }
  }

  return { workspaces, rootChangeFiles };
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

/**
 * The candidates changed since `ref`, or depending on a workspace that did.
 * @template {import("./workspaces.mjs").Workspace} T
 * @param {object} params
 * @param {import("./workspaces.mjs").Project} params.project
 * @param {T[]} params.candidates
 * @param {string} params.ref
 */
export function selectAffectedWorkspaces({ project, candidates, ref }) {
  const changedFiles = getChangedFiles(project.root, ref);
  const allPaths = project.workspaces.map((workspace) => workspace.path);
  const { workspaces: changedPaths, rootChangeFiles } = selectChangedWorkspaces(allPaths, changedFiles);
  const affectedPaths = expandWithDependents(changedPaths, project.dependents);
  const affected = candidates.filter((workspace) => affectedPaths.has(workspace.path));

  return {
    hasChanges: changedFiles.length > 0,
    rootChangeFiles,
    affected,
    dependents: affected.filter((workspace) => !changedPaths.has(workspace.path)).map((workspace) => workspace.name)
  };
}
