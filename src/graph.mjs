/**
 * @param {readonly import("./workspaces.mjs").Workspace[]} workspaces
 * @returns {Map<string, Set<string>>} workspace path → paths of the workspaces depending on it
 */
export function buildDependentsGraph(workspaces) {
  const pathByName = new Map(workspaces.filter(({ pkg }) => pkg?.name).map(({ pkg, path }) => [pkg.name, path]));
  const dependents = new Map(workspaces.map(({ path }) => [path, new Set()]));

  for (const { path: wsPath, pkg } of workspaces) {
    for (const depName of Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies })) {
      const depPath = pathByName.get(depName);
      if (depPath && depPath !== wsPath) {
        dependents.get(depPath).add(wsPath);
      }
    }
  }

  return dependents;
}

export function expandWithDependents(changedPaths, dependentsGraph) {
  const result = new Set();
  const queue = [...changedPaths];

  while (queue.length > 0) {
    const wsPath = queue.pop();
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
