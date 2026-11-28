/**
 * @param {readonly import("./workspaces.mjs").Workspace[]} workspaces
 * @returns {Map<string, Set<string>>} workspace path → paths of the workspaces depending on it
 */
export function buildDependentsGraph(workspaces) {
  const pathByName = new Map(workspaces.flatMap(({ pkg, path }) => (pkg?.name ? [[pkg.name, path]] : [])));
  /** @type {Map<string, Set<string>>} */
  const dependents = new Map(workspaces.map(({ path }) => [path, new Set()]));

  for (const { path: wsPath, pkg } of workspaces) {
    for (const depName of Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies })) {
      const depPath = pathByName.get(depName);
      if (depPath && depPath !== wsPath) {
        dependents.get(depPath)?.add(wsPath);
      }
    }
  }

  return dependents;
}

/**
 * @param {Iterable<string>} changedPaths
 * @param {Map<string, Set<string>>} dependentsGraph
 * @returns {Set<string>} the changed paths and, transitively, their dependents
 */
export function expandWithDependents(changedPaths, dependentsGraph) {
  /** @type {Set<string>} */
  const result = new Set();
  const queue = [...changedPaths];

  let wsPath;
  while ((wsPath = queue.pop()) !== undefined) {
    if (result.has(wsPath)) {
      continue;
    }
    result.add(wsPath);

    for (const dependent of dependentsGraph.get(wsPath) ?? []) {
      if (!result.has(dependent)) {
        queue.push(dependent);
      }
    }
  }

  return result;
}
