import { expandWithDependents } from "./graph.mjs";
import { findOwningWorkspace } from "./workspaces.mjs";

/**
 * @param {string[]} resolvedWorkspaces
 * @param {string[]} changedFiles
 */
export function selectChangedWorkspaces(resolvedWorkspaces, changedFiles) {
  /** @type {Set<string>} */
  const workspaces = new Set();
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
 * @template {import("./workspaces.mjs").Workspace} T
 * @param {{ project: import("./workspaces.mjs").Project, candidates: T[], changedFiles: string[] }} params
 */
export function selectAffectedWorkspaces({ project, candidates, changedFiles }) {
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
