import { watch } from "node:fs";
import path from "node:path";

import { expandWithDependents } from "./graph.mjs";
import { findOwningWorkspace } from "./workspaces.mjs";

const IGNORED_SEGMENTS = new Set(["node_modules", "coverage", ".git"]);

/** @param {string} relPath */
function isIgnored(relPath) {
  return relPath.split(path.sep).some((segment) => IGNORED_SEGMENTS.has(segment) || segment.startsWith("."));
}

/**
 * @param {string} relPath
 * @param {string[]} workspaces
 */
function matchWorkspace(relPath, workspaces) {
  return findOwningWorkspace(workspaces, relPath.split(path.sep).join("/"));
}

/**
 * @param {object} params
 * @param {string} params.root
 * @param {string[]} params.workspaces
 * @param {(changed: Set<string>) => void} params.onChange
 * @param {(wsPath: string) => boolean} params.isSuppressed
 * @param {number} [params.debounceMs]
 */
function watchWorkspaces({ root, workspaces, onChange, isSuppressed, debounceMs = 300 }) {
  /** @type {Set<string>} */
  const pending = new Set();
  /** @type {NodeJS.Timeout | undefined} */
  let timer;

  const watcher = watch(root, { recursive: true }, (eventType, filename) => {
    if (!filename || isIgnored(filename)) {
      return;
    }

    const wsPath = matchWorkspace(filename, workspaces);
    if (!wsPath || isSuppressed(wsPath)) {
      return;
    }

    pending.add(wsPath);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const changed = new Set(pending);
      pending.clear();
      onChange(changed);
    }, debounceMs);
  });

  return {
    close() {
      clearTimeout(timer);
      watcher.close();
    }
  };
}

// A run can write files inside its own workspace (coverage, artifacts) just after it
// exits; ignoring them briefly stops the workspace from re-triggering itself forever.
const SETTLE_COOLDOWN_MS = 500;

/**
 * Calls `rerun(affected, changed)` on each change, with the changed workspaces
 * and the candidates among them and their dependents, until the signal aborts.
 * Rejects if a rerun fails for another reason than that abort.
 * @template {import("./workspaces.mjs").Workspace} T
 * @param {object} params
 * @param {import("./workspaces.mjs").Project} params.project
 * @param {T[]} params.candidates
 * @param {(affected: T[], changed: import("./workspaces.mjs").Workspace[]) => Promise<void>} params.rerun
 * @param {AbortSignal} params.signal
 * @returns {Promise<void>}
 */
export function watchAndRerun({ project, candidates, rerun, signal }) {
  /** @type {PromiseWithResolvers<void>} */
  const { promise: stopped, resolve: stop, reject: fail } = Promise.withResolvers();
  const projectByPath = new Map(project.workspaces.map((workspace) => [workspace.path, workspace]));
  const candidateByPath = new Map(candidates.map((workspace) => [workspace.path, workspace]));
  /** @type {Set<string>} */
  const settling = new Set();

  /** @param {Set<string>} changedPaths */
  async function onChange(changedPaths) {
    const affected = [...expandWithDependents(changedPaths, project.dependents)].flatMap((wsPath) => candidateByPath.get(wsPath) ?? []);
    if (affected.length === 0) {
      return;
    }

    for (const workspace of affected) {
      settling.add(workspace.path);
    }
    try {
      await rerun(affected, [...changedPaths].flatMap((wsPath) => projectByPath.get(wsPath) ?? []));
    }
    catch (error) {
      if (!signal.aborted) {
        fail(error);
      }
    }
    finally {
      setTimeout(() => {
        for (const workspace of affected) {
          settling.delete(workspace.path);
        }
      }, SETTLE_COOLDOWN_MS).unref();
    }
  }

  const watcher = watchWorkspaces({
    root: project.root,
    workspaces: [...projectByPath.keys()],
    isSuppressed: (wsPath) => settling.has(wsPath),
    onChange
  });

  if (signal.aborted) {
    stop();
  }
  signal.addEventListener("abort", () => stop(), { once: true });

  return stopped.finally(() => watcher.close());
}
