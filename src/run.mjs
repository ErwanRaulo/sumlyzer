import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { loadProject, selectRunnable } from "./workspaces.mjs";
import { runWorkspaces } from "./schedule.mjs";
import { writeJunitReport } from "./junitReport.mjs";
import { resolveChangedRef, selectAffectedWorkspaces } from "./changed.mjs";
import { watchAndRerun } from "./watch.mjs";

/**
 * Returns whether the run failed: a workspace failed or the JUnit report couldn't be written.
 * @param {object} params
 * @param {RunConfig} params.config
 * @param {Reporter} params.reporter
 * @param {AbortSignal} params.signal
 * @param {import("./workspaces.mjs").RunnableWorkspace[]} params.workspaces
 * @param {string} [params.junitPath]
 * @returns {Promise<boolean>}
 */
async function runOnce({ config, reporter, signal, workspaces, junitPath }) {
  const junitDir = junitPath ? await mkdtemp(path.join(tmpdir(), "sumlyzer-junit-")) : null;

  let completed, skipped;
  /** @type {import("./junitReport.mjs").JunitReportOutcome | undefined} */
  let junit;
  try {
    ({ completed, skipped } = await runWorkspaces(workspaces, {
      config,
      junitDir,
      signal,
      onStart: (workspace) => reporter.printWorkspaceStart(workspace.name),
      onResult: (workspace, result) => reporter.printWorkspaceResult(workspace.name, result)
    }));

    if (junitDir && junitPath) {
      junit = await writeJunitReport(config.root, junitPath, completed);
      reporter.printJunitReport(junit);
    }
  }
  finally {
    if (junitDir) {
      await rm(junitDir, { recursive: true, force: true });
    }
  }

  reporter.printSummary(completed, skipped);
  reporter.reportOutcome(completed);

  return completed.some((result) => !result.passed) || Boolean(junit?.error);
}

/**
 * The candidates to run: the changed ones and their dependents.
 * @param {object} params
 * @param {Reporter} params.reporter
 * @param {import("./workspaces.mjs").Project} params.project
 * @param {import("./workspaces.mjs").RunnableWorkspace[]} params.candidates
 * @param {string} [params.ref]
 */
function selectChanged({ reporter, project, candidates, ref }) {
  const changedRef = resolveChangedRef(project.root, ref);
  reporter.printChangedRef(changedRef);

  const selection = selectAffectedWorkspaces({ project, candidates, ref: changedRef.ref });
  reporter.printChangedSelection({ label: changedRef.label, total: candidates.length, selection });

  return selection.affected;
}

/** @typedef {typeof import("./reporter.mjs")} Reporter */

/**
 * @typedef {object} RunConfig
 * @property {string} root absolute path of the project
 * @property {string} scriptName
 * @property {boolean} ff
 * @property {string} [junitPath]
 * @property {number} concurrency
 * @property {boolean} changed
 * @property {string} [ref]
 * @property {boolean} watch
 */

/**
 * @param {RunConfig} config
 * @param {object} deps
 * @param {Reporter} deps.reporter output for every step
 * @param {AbortSignal} [deps.signal] stops the run: kills the running scripts and rejects
 *   with its reason, except in watch mode after the first run, where it stops watching
 * @returns {Promise<{ failed: boolean }>}
 */
export async function main(config, { reporter, signal = new AbortController().signal }) {
  const { root, scriptName, junitPath, changed, ref, watch } = config;

  const project = await loadProject(root);
  const { runnable, ownReporterConflicts } = selectRunnable(project.workspaces, scriptName);

  reporter.printOwnReporterSkips(scriptName, ownReporterConflicts);
  if (runnable.length === 0) {
    reporter.printNothingToRun(scriptName, ownReporterConflicts);
    return { failed: false };
  }

  let workspaces = runnable;
  if (changed) {
    workspaces = selectChanged({ reporter, project, candidates: workspaces, ref });
    if (workspaces.length === 0) {
      if (junitPath) {
        reporter.printNoJunitWritten(junitPath);
      }
      return { failed: false };
    }
  }

  let failed = await runOnce({ config, reporter, signal, workspaces, junitPath });

  if (watch) {
    await watchAndRerun({
      project,
      candidates: workspaces,
      signal,
      rerun: async (affected, changed) => {
        reporter.printWatchRerun(changed, affected);
        failed = (await runOnce({ config, reporter, signal, workspaces: affected, junitPath: undefined })) || failed;
      }
    });
    reporter.printWatchStopping();
  }

  return { failed };
}
