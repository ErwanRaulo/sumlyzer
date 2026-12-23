/** An expected failure: the CLI prints its message, without a stack trace. */
export class SumlyzerError extends Error {
  level = "error";
}

export class UsageError extends SumlyzerError {
  level = "info";

  /** @param {string} message */
  constructor(message) {
    super(`${message}. Run "sumlyzer --help" for usage.`);
    this.name = "UsageError";
  }
}

export class NoWorkspacesError extends SumlyzerError {
  level = "info";

  constructor() {
    super("Your project does not have any workspaces.");
    this.name = "NoWorkspacesError";
  }
}

export class RootPackageJsonError extends SumlyzerError {
  /**
   * @param {string} root
   * @param {NodeJS.ErrnoException} cause
   */
  constructor(root, cause) {
    super(cause.code === "ENOENT"
      ? `No package.json found in ${root}. Run sumlyzer from the root of an npm workspaces project.`
      : `could not read the root package.json (${cause.message})`, { cause });
    this.name = "RootPackageJsonError";
  }
}

export class InvalidPackageJsonError extends SumlyzerError {
  /** @param {{ workspace: import("./workspaces.mjs").Workspace, message: string }[]} entries */
  constructor(entries) {
    super(entries.map(({ workspace, message }) => `${workspace.name}: could not read its package.json (${message})`).join("\n"));
    this.name = "InvalidPackageJsonError";
    this.entries = entries;
  }
}

export class WorkspaceLaunchError extends SumlyzerError {
  /**
   * @param {import("./workspaces.mjs").Workspace} workspace
   * @param {string} scriptName
   * @param {Error} cause
   */
  constructor(workspace, scriptName, cause) {
    super(`${workspace.name}: could not launch "${scriptName}" (${cause.message})`, { cause });
    this.name = "WorkspaceLaunchError";
    this.workspace = workspace;
    this.scriptName = scriptName;
  }
}

export class GitDiffError extends SumlyzerError {
  /**
   * @param {string} ref
   * @param {string} reason
   */
  constructor(ref, reason) {
    super(`could not compute changed files against "${ref}" (${reason})`);
    this.name = "GitDiffError";
    this.ref = ref;
  }
}

export class NoDefaultRefError extends SumlyzerError {
  constructor() {
    super("--changed: no uncommitted changes and no upstream branch to compare against. Pass a git ref, e.g. --ref origin/main.");
    this.name = "NoDefaultRefError";
  }
}

/** Not printed: the CLI exits with 128 + the signal number, as shells do. */
export class InterruptedError extends Error {
  /** @param {"SIGINT" | "SIGTERM"} signal */
  constructor(signal) {
    super(`interrupted by ${signal}`);
    this.name = "InterruptedError";
    this.signal = signal;
    this.exitCode = signal === "SIGINT" ? 130 : 143;
  }
}
