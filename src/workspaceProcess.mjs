import { spawn } from "node:child_process";

import { currentPlatform } from "./platform.mjs";
import { runner } from "./runner.mjs";
import { scriptEnv } from "./scriptEnv.mjs";

/**
 * @param {import("node:child_process").ChildProcess} child
 * @returns {Promise<number>}
 */
function waitForExit(child) {
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

/** The scripts running at a given time, so they can all be killed at once. */
export class ChildProcesses {
  /** @type {Set<import("node:child_process").ChildProcess>} */
  #running = new Set();
  #platform;

  /** @param {import("./platform.mjs").Platform} [platform] */
  constructor(platform = currentPlatform) {
    this.#platform = platform;
  }

  /**
   * Runs a shell command, capturing its output.
   * @param {string} command
   * @param {{ cwd: string, env: NodeJS.ProcessEnv }} options
   * @returns {Promise<{ exitCode: number, stdout: Buffer[], stderr: Buffer[] }>}
   */
  async run(command, { cwd, env }) {
    const child = spawn(command, { cwd, env, shell: true, detached: this.#platform.detached });
    this.#running.add(child);
    /** @type {Buffer[]} */
    const stdout = [];
    /** @type {Buffer[]} */
    const stderr = [];

    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));

    try {
      return { exitCode: await waitForExit(child), stdout, stderr };
    }
    finally {
      this.#running.delete(child);
    }
  }

  killAll() {
    for (const child of this.#running) {
      this.#platform.killTree(child);
    }
  }
}

/**
 * Phases stop at the first failure, like npm run.
 * @param {object} params
 * @param {string} params.root
 * @param {import("./workspaces.mjs").RunnableWorkspace} params.workspace
 * @param {string} [params.junitDestPath]
 * @param {ChildProcesses} params.processes
 */
async function runPhases({ root, workspace, junitDestPath, processes }) {
  const cwd = workspace.dir;
  /** @type {Buffer[]} */
  const stdout = [];
  /** @type {Buffer[]} */
  const stderr = [];
  let exitCode = 0;

  for (const phase of workspace.phases) {
    const result = await processes.run(phase.command, { cwd, env: scriptEnv({ root, workspace, phase, junitDestPath }) });
    exitCode = result.exitCode;
    stdout.push(...result.stdout);
    stderr.push(...result.stderr);

    if (exitCode !== 0) {
      break;
    }
  }

  return {
    exitCode,
    stdout: Buffer.concat(stdout).toString("utf8"),
    stderr: Buffer.concat(stderr).toString("utf8")
  };
}

/**
 * @typedef {object} WorkspaceResult
 * @property {import("./workspaces.mjs").RunnableWorkspace} workspace
 * @property {number} exitCode
 * @property {boolean} passed
 * @property {number} durationMs
 * @property {string} [junitDestPath]
 * @property {import("./runners/nodeTestEvents.mjs").ReportedCounts | null} counts null when the runner's events were not found
 * @property {import("./runners/nodeTestEvents.mjs").ReportedFailure[]} failures
 * @property {string} output the captured output, for workspaces the runner can't parse
 */

/**
 * @param {object} params
 * @param {string} params.root
 * @param {import("./workspaces.mjs").RunnableWorkspace} params.workspace
 * @param {string} [params.junitDestPath]
 * @param {ChildProcesses} params.processes
 * @returns {Promise<WorkspaceResult>}
 */
export async function runWorkspace({ root, workspace, junitDestPath, processes }) {
  const start = Date.now();
  const captured = await runPhases({ root, workspace, junitDestPath, processes });

  return {
    workspace,
    exitCode: captured.exitCode,
    passed: captured.exitCode === 0,
    durationMs: Date.now() - start,
    junitDestPath,
    ...runner.parseResult(captured)
  };
}
