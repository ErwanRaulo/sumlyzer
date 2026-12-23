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
 * @property {string} dir absolute
 * @property {Record<string, any> | null} pkg null without a package.json
 */

/**
 * @typedef {object} ScriptPhase
 * @property {string} event
 * @property {string} command
 * @property {boolean} [isMain]
 */

/** @typedef {Workspace & { pkg: Record<string, any>, phases: ScriptPhase[] }} RunnableWorkspace */

/**
 * Every workspace, with or without the script: --changed and --watch follow
 * dependencies through the ones without it.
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

/**
 * npm accepts both `[...]` and `{ "packages": [...] }`.
 * @param {Record<string, any>} rootPkg
 * @returns {string[]}
 */
function workspaceEntries({ workspaces }) {
  const entries = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
  return Array.isArray(entries) ? entries : [];
}

// npm's interpretation of "workspaces": directory globs, "!" entries excluded.
/** @param {string[]} entries */
function splitWorkspacePatterns(entries) {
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

/** @param {string} root */
async function resolveWorkspacePaths(root) {
  let rootPkg;
  try {
    rootPkg = readJson(path.join(root, "package.json"));
  }
  catch (error) {
    throw new RootPackageJsonError(root, /** @type {NodeJS.ErrnoException} */ (error));
  }

  const entries = workspaceEntries(rootPkg);
  if (entries.length === 0) {
    throw new NoWorkspacesError();
  }

  const { patterns, ignore } = splitWorkspacePatterns(entries);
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

/** @param {string} dir */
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
 * @param {string} root
 * @returns {Promise<Project>}
 */
export async function loadProject(root) {
  const workspaces = [];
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
 * @param {readonly Workspace[]} workspaces
 * @param {string} scriptName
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
