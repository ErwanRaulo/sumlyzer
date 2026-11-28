/**
 * An expected failure the CLI reports as a message, without a stack trace.
 * "info" ones are printed as plain information, the others as errors.
 */
export class SumlyzerError extends Error {
  /** @type {"info" | "error"} */
  level = "error";
}

export class UsageError extends SumlyzerError {
  level = /** @type {const} */ ("info");

  /** @param {string} message */
  constructor(message) {
    super(`${message}. Run "sumlyzer --help" for usage.`);
    this.name = "UsageError";
  }
}

export class NoWorkspacesError extends SumlyzerError {
  level = /** @type {const} */ ("info");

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

/**
 * Not reported as a message: the run was stopped by a signal, the CLI exits
 * with the conventional 128 + signal number.
 */
export class InterruptedError extends Error {
  /** @param {"SIGINT" | "SIGTERM"} signal */
  constructor(signal) {
    super(`interrupted by ${signal}`);
    this.name = "InterruptedError";
    this.signal = signal;
    this.exitCode = signal === "SIGINT" ? 130 : 143;
  }
}
