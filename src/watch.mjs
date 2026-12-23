import { statSync, watch } from "node:fs";
import path from "node:path";

import { expandWithDependents } from "./graph.mjs";
import { RerunQueue } from "./rerunQueue.mjs";
import { findOwningWorkspace } from "./workspaces.mjs";

const IGNORED_SEGMENTS = new Set(["node_modules", "coverage", ".git"]);

/** @param {string} relPath */
function isIgnored(relPath) {
  return relPath.split(path.sep).some((segment) => IGNORED_SEGMENTS.has(segment) || segment.startsWith("."));
}

/**
 * @param {string} root
 * @param {string[]} wsPaths
 * @param {(wsPath: string, file: string, modifiedAt: number) => void} onChange
 */
function watchFiles(root, wsPaths, onChange) {
  return watch(root, { recursive: true }, (eventType, filename) => {
    if (!filename || isIgnored(filename)) {
      return;
    }

    const file = filename.split(path.sep).join("/");
    const wsPath = findOwningWorkspace(wsPaths, file);
    if (wsPath) {
      onChange(wsPath, file, statSync(path.join(root, filename), { throwIfNoEntry: false })?.mtimeMs ?? 0);
    }
  });
}

/**
 * Runs `firstRun()`, then `rerun(affected, changed)` on each change, one at a time,
 * with the changed workspaces and the candidates among them and their dependents,
 * until the signal aborts. Rejects if a run fails for another reason, or if the
 * signal aborts during the first one.
 * @template {import("./workspaces.mjs").Workspace} T
 * @param {object} params
 * @param {import("./workspaces.mjs").Project} params.project
 * @param {T[]} params.candidates
 * @param {T[]} params.initial the ones `firstRun()` runs, not called when there are none
 * @param {() => Promise<void>} params.firstRun
 * @param {(affected: T[], changed: import("./workspaces.mjs").Workspace[]) => Promise<void>} params.rerun
 * @param {(files: string[]) => void} params.onGenerated called with the files that stop re-running their workspace
 * @param {AbortSignal} params.signal
 */
export async function watchAndRerun({ project, candidates, initial, firstRun, rerun, onGenerated, signal }) {
  const candidatePaths = new Set(candidates.map((workspace) => workspace.path));
  const queue = new RerunQueue({ signal });
  const watcher = watchFiles(project.root, project.workspaces.map((workspace) => workspace.path), (wsPath, file, modifiedAt) => queue.add(wsPath, file, modifiedAt));

  try {
    await queue.process({
      wsPaths: initial.map((workspace) => workspace.path),
      firstRun: initial.length > 0 ? firstRun : async () => {},
      selectAffected: (changedPaths) => new Set([...expandWithDependents(changedPaths, project.dependents)].filter((wsPath) => candidatePaths.has(wsPath))),
      rerun: (changedPaths, affectedPaths) => rerun(
        candidates.filter((workspace) => affectedPaths.has(workspace.path)),
        project.workspaces.filter((workspace) => changedPaths.has(workspace.path))
      ),
      onGenerated
    });
  }
  finally {
    watcher.close();
  }
}
