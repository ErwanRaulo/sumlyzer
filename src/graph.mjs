/** @param {import("./workspaces.mjs").Workspace["pkg"]} pkg */
function dependencyNames(pkg) {
  return Object.keys({
    ...pkg?.dependencies,
    ...pkg?.devDependencies,
    ...pkg?.peerDependencies,
    ...pkg?.optionalDependencies
  });
}

/** @param {readonly import("./workspaces.mjs").Workspace[]} workspaces */
export function buildDependentsGraph(workspaces) {
  const pathByName = new Map(workspaces.flatMap(({ pkg, path }) => (pkg?.name ? [[pkg.name, path]] : [])));
  /** @type {Map<string, Set<string>>} */
  const dependents = new Map(workspaces.map(({ path }) => [path, new Set()]));

  for (const { path: wsPath, pkg } of workspaces) {
    for (const depName of dependencyNames(pkg)) {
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
