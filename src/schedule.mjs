import path from "node:path";

import { WorkspaceLaunchError } from "./errors.mjs";
import { ChildProcesses, runWorkspace } from "./workspaceProcess.mjs";

/** @typedef {import("./workspaces.mjs").RunnableWorkspace} RunnableWorkspace */
/** @typedef {import("./workspaceProcess.mjs").WorkspaceResult} WorkspaceResult */

/**
 * A slot left undefined never started (--ff stopped scheduling first): skipped.
 * @param {(WorkspaceResult | undefined)[]} results
 * @param {RunnableWorkspace[]} workspaces
 */
function partitionResults(results, workspaces) {
  const completed = [];
  const skipped = [];
  for (const [index, result] of results.entries()) {
    if (result === undefined) {
      skipped.push(workspaces[index]);
    }
    else {
      completed.push(result);
    }
  }

  return { completed, skipped };
}

/**
 * Settles as soon as the signal aborts, without waiting for the killed scripts to exit.
 * @template T
 * @param {Promise<T>} promise
 * @param {AbortSignal} signal
 * @param {() => void} onAbort
 */
async function untilAborted(promise, signal, onAbort) {
  /** @type {PromiseWithResolvers<never>} */
  const { promise: aborted, reject } = Promise.withResolvers();
  const onAbortEvent = () => {
    onAbort();
    reject(signal.reason);
  };
  signal.addEventListener("abort", onAbortEvent, { once: true });

  try {
    return await Promise.race([promise, aborted]);
  }
  finally {
    signal.removeEventListener("abort", onAbortEvent);
  }
}

/**
 * Aborting `params.signal` kills the running scripts and rejects with its reason.
 * @param {RunnableWorkspace[]} workspaces
 * @param {object} params
 * @param {Pick<import("./run.mjs").RunConfig, "root" | "scriptName" | "ff" | "concurrency">} params.config
 * @param {string | null} params.junitDir
 * @param {AbortSignal} params.signal
 * @param {(workspace: RunnableWorkspace) => void} params.onStart
 * @param {(workspace: RunnableWorkspace, result: WorkspaceResult) => void} params.onResult
 */
export async function runWorkspaces(workspaces, { config, junitDir, signal, onStart, onResult }) {
  signal.throwIfAborted();
  const { root, scriptName, ff, concurrency } = config;
  /** @type {(WorkspaceResult | undefined)[]} */
  const results = new Array(workspaces.length);
  const processes = new ChildProcesses();
  let stopScheduling = false;
  let nextIndex = 0;

  async function worker() {
    while (!stopScheduling && !signal.aborted && nextIndex < workspaces.length) {
      const index = nextIndex++;
      const workspace = workspaces[index];
      onStart(workspace);

      const workspaceJunitDir = junitDir ? path.join(junitDir, String(index)) : undefined;

      let result;
      try {
        result = await runWorkspace({ root, workspace, junitDir: workspaceJunitDir, processes });
      }
      catch (error) {
        stopScheduling = true;
        processes.killAll();
        throw new WorkspaceLaunchError(workspace, scriptName, /** @type {Error} */ (error));
      }
      if (signal.aborted) {
        return; // Killed, not failed: nothing to report.
      }
      results[index] = result;
      onResult(workspace, result);

      if (!result.passed && ff) {
        stopScheduling = true;
      }
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, workspaces.length));
  const workers = Promise.all(Array.from({ length: workerCount }, worker));
  await untilAborted(workers, signal, () => processes.killAll());

  return partitionResults(results, workspaces);
}
