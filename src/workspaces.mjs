import { readFileSync } from "node:fs";
import path from "node:path";

import { glob } from "glob";

import { runner } from "./runner.mjs";
import { buildDependentsGraph } from "./graph.mjs";
import { NoWorkspacesError, InvalidPackageJsonError, RootPackageJsonError } from "./errors.mjs";

/**
 * @typedef {object} Workspace
 * @property {string} path relative to the root, with "/" separators on every platform
 * @property {string} name
 * @property {string} dir absolute directory
 * @property {Record<string, any> | null} pkg its package.json, null when it has none
 */

/**
 * @typedef {object} ScriptPhase
 * @property {string} event
 * @property {string} command
 * @property {boolean} [isMain]
 */

/** @typedef {Workspace & { pkg: Record<string, any>, phases: ScriptPhase[] }} RunnableWorkspace */

/**
 * Every workspace of the project, whether it has the script or not: the ones
 * without it still matter to --changed and --watch, through the dependents graph.
 * @typedef {object} Project
 * @property {string} root
 * @property {readonly Workspace[]} workspaces
 * @property {Map<string, Set<string>>} dependents workspace path → paths of the workspaces depending on it
 */

/** @param {string | null | undefined} wsPath */
export function workspaceName(wsPath) {
  return (wsPath ?? "").replace(/^workspaces[\\/]/, "");
}

// The innermost match wins: a file in a nested workspace belongs to it, not to its parent.
/**
 * @param {Iterable<string>} wsPaths
 * @param {string} file relative to the root, with "/" separators
 * @returns {string | undefined}
 */
export function findOwningWorkspace(wsPaths, file) {
  /** @type {string | undefined} */
  let owner;
  for (const wsPath of wsPaths) {
    const contains = file === wsPath || file.startsWith(`${wsPath}/`);
    if (contains && (owner === undefined || wsPath.length > owner.length)) {
      owner = wsPath;
    }
  }

  return owner;
}

/** @param {string} file */
function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

// npm's interpretation of "workspaces": directory globs, "!" entries excluded.
/** @param {string[]} entries */
function splitWorkspacePatterns(entries) {
  /** @type {string[]} */
  const patterns = [];
  const ignore = ["**/node_modules/**"];

  for (const entry of entries) {
    if (entry.startsWith("!")) {
      ignore.push(entry.slice(1));
    }
    else {
      patterns.push(entry.endsWith("/") ? entry : `${entry}/`);
    }
  }

  return { patterns, ignore };
}

/**
 * @param {string} root
 * @returns {Promise<string[]>}
 */
async function resolveWorkspacePaths(root) {
  let rootPkg;
  try {
    rootPkg = readJson(path.join(root, "package.json"));
  }
  catch (error) {
    throw new RootPackageJsonError(root, /** @type {NodeJS.ErrnoException} */ (error));
  }

  if (!rootPkg.workspaces || rootPkg.workspaces.length === 0) {
    throw new NoWorkspacesError();
  }

  const { patterns, ignore } = splitWorkspacePatterns(rootPkg.workspaces);
  /** @type {Set<string>} */
  const resolved = new Set();

  for (const pattern of patterns) {
    // posix: "/" separators on Windows too, like git and fs.watch.
    const matches = await glob(pattern, { cwd: root, ignore, posix: true });

    for (const match of matches.sort((a, b) => a.localeCompare(b, "en"))) {
      resolved.add(match);
    }
  }

  return [...resolved];
}

/**
 * @param {string} dir
 * @returns {{ pkg: Record<string, any> | null, invalid?: string }}
 */
function readWorkspacePackage(dir) {
  try {
    return { pkg: readJson(path.join(dir, "package.json")) };
  }
  catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    return code === "ENOENT" ? { pkg: null } : { pkg: null, invalid: message };
  }
}

/**
 * Reads every workspace's package.json, once.
 * @param {string} root
 * @returns {Promise<Project>}
 */
export async function loadProject(root) {
  /** @type {Workspace[]} */
  const workspaces = [];
  /** @type {{ workspace: Workspace, message: string }[]} */
  const invalid = [];

  for (const wsPath of await resolveWorkspacePaths(root)) {
    const dir = path.join(root, wsPath);
    const { pkg, invalid: message } = readWorkspacePackage(dir);
    const workspace = Object.freeze({ path: wsPath, name: workspaceName(wsPath), dir, pkg });

    workspaces.push(workspace);
    if (message !== undefined) {
      invalid.push({ workspace, message });
    }
  }

  if (invalid.length > 0) {
    throw new InvalidPackageJsonError(invalid);
  }

  return { root, workspaces, dependents: buildDependentsGraph(workspaces) };
}

/**
 * pre/post hooks run like npm run does, around the main script.
 * @param {Record<string, string>} scripts
 * @param {string} scriptName
 * @returns {ScriptPhase[]}
 */
function scriptPhases(scripts, scriptName) {
  return [
    { event: `pre${scriptName}`, command: scripts[`pre${scriptName}`] },
    { event: scriptName, command: scripts[scriptName], isMain: true },
    { event: `post${scriptName}`, command: scripts[`post${scriptName}`] }
  ].filter((phase) => phase.command);
}

/**
 * The workspaces that have the script, minus those whose script sets its own
 * test reporter, which would collide with the runner's.
 * @param {readonly Workspace[]} workspaces
 * @param {string} scriptName
 * @returns {{ runnable: RunnableWorkspace[], ownReporterConflicts: RunnableWorkspace[] }}
 */
export function selectRunnable(workspaces, scriptName) {
  /** @type {RunnableWorkspace[]} */
  const runnable = [];
  /** @type {RunnableWorkspace[]} */
  const ownReporterConflicts = [];

  for (const workspace of workspaces) {
    const { pkg } = workspace;
    if (!pkg?.scripts?.[scriptName]) {
      continue;
    }

    const withPhases = Object.freeze({ ...workspace, pkg, phases: scriptPhases(pkg.scripts, scriptName) });
    const conflicts = withPhases.phases.some((phase) => runner.hasOwnReporter(phase.command));
    (conflicts ? ownReporterConflicts : runnable).push(withPhases);
  }

  return { runnable, ownReporterConflicts };
}
