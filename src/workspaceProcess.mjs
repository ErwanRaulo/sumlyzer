import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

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

const KILL_GRACE_MS = 2000;

export class ChildProcesses {
  /** @type {Map<import("node:child_process").ChildProcess, Promise<number>>} */
  #running = new Map();
  #isStopped = false;
  #platform;

  /** @param {import("./platform.mjs").Platform} [platform] */
  constructor(platform = currentPlatform) {
    this.#platform = platform;
  }

  get isStopped() {
    return this.#isStopped;
  }

  /**
   * `shouldKill` gets each chunk of stdout; a script it kills counts as failed.
   * @param {string} command
   * @param {{ cwd: string, env: NodeJS.ProcessEnv, shouldKill?: (chunk: Buffer) => boolean }} options
   */
  async run(command, { cwd, env, shouldKill }) {
    if (this.#isStopped) {
      return { exitCode: 1, stdout: [], stderr: [] }; // A stopped pre script may exit with 0.
    }

    const child = spawn(command, { cwd, env, shell: true, detached: this.#platform.detached });
    const exited = waitForExit(child);
    this.#running.set(child, exited);
    /** @type {Buffer[]} */
    const stdout = [];
    /** @type {Buffer[]} */
    const stderr = [];
    let isKilled = false;

    child.stdout.on("data", (chunk) => {
      stdout.push(chunk);
      if (!isKilled && shouldKill?.(chunk)) {
        isKilled = true;
        void this.#terminate(new Map([[child, exited]]));
      }
    });
    child.stderr.on("data", (chunk) => stderr.push(chunk));

    try {
      const exitCode = await exited;
      return { exitCode: isKilled ? 1 : exitCode, stdout, stderr };
    }
    finally {
      this.#running.delete(child);
    }
  }

  /** Resolves once every process has exited, killing for good those that ignore SIGTERM. */
  async stop() {
    this.#isStopped = true;
    await this.#terminate(this.#running);
  }

  /** @param {ReadonlyMap<import("node:child_process").ChildProcess, Promise<number>>} children */
  async #terminate(children) {
    const allExited = Promise.allSettled(children.values());
    this.#killAll(children, "SIGTERM");
    await Promise.race([allExited, delay(KILL_GRACE_MS, undefined, { ref: false })]);
    this.#killAll(children, "SIGKILL");
  }

  /**
   * @param {ReadonlyMap<import("node:child_process").ChildProcess, Promise<number>>} children
   * @param {"SIGTERM" | "SIGKILL"} signal
   */
  #killAll(children, signal) {
    for (const child of children.keys()) {
      if (this.#running.has(child)) {
        this.#platform.killTree(child, signal);
      }
    }
  }
}

/**
 * Phases stop at the first failure, like npm run.
 * @param {Parameters<typeof runWorkspace>[0]} params
 */
async function runPhases({ root, workspace, junitDir, failFast, processes }) {
  const cwd = workspace.dir;
  const stdout = [];
  const stderr = [];
  let exitCode = 0;

  for (const phase of workspace.phases) {
    const result = await processes.run(phase.command, {
      cwd,
      env: scriptEnv({ root, workspace, phase, junitDir, failFast }),
      shouldKill: failFast ? runner.createBailDetector() : undefined
    });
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
 * @property {string} [junitDir]
 * @property {import("./runners/nodeTestEvents.mjs").ReportedCounts | null} counts null when the runner's events were not found, or it was cut short by --ff
 * @property {import("./runners/nodeTestEvents.mjs").ReportedFailure[]} failures
 * @property {import("./runners/nodeTestEvents.mjs").ReportedOutput[]} testOutputs
 * @property {number} isolationSavingMs estimated, if the test files shared a single process
 * @property {string} output the captured output, for workspaces the runner can't parse
 */

/**
 * `failFast` kills the script at its first failing test.
 * @param {{ root: string, workspace: import("./workspaces.mjs").RunnableWorkspace, junitDir?: string, failFast?: boolean, processes: ChildProcesses }} params
 * @returns {Promise<WorkspaceResult>}
 */
export async function runWorkspace({ root, workspace, junitDir, failFast, processes }) {
  const start = Date.now();
  const captured = await runPhases({ root, workspace, junitDir, failFast, processes });

  return {
    workspace,
    exitCode: captured.exitCode,
    passed: captured.exitCode === 0,
    durationMs: Date.now() - start,
    junitDir,
    ...runner.parseResult(captured)
  };
}
