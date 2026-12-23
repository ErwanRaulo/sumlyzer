import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { loadProject, selectRunnable } from "./workspaces.mjs";
import { runWorkspaces } from "./schedule.mjs";
import { writeJunitReport } from "./junitReport.mjs";
import { selectAffectedWorkspaces } from "./changed.mjs";
import { getChangedFiles, resolveChangedRef } from "./git.mjs";
import { watchAndRerun } from "./watch.mjs";

/**
 * Returns whether the run failed: a workspace failed or the JUnit report couldn't be written.
 * @param {{ config: RunConfig, reporter: Reporter, signal: AbortSignal, workspaces: RunnableWorkspace[] }} params
 */
async function runOnce({ config, reporter, signal, workspaces }) {
  const { junitPath } = config;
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

/** @param {{ reporter: Reporter, project: import("./workspaces.mjs").Project, candidates: RunnableWorkspace[], ref?: string }} params */
function selectChanged({ reporter, project, candidates, ref }) {
  const changedRef = resolveChangedRef(project.root, ref);
  reporter.printChangedRef(changedRef);

  const changedFiles = getChangedFiles(project.root, changedRef.ref);
  const selection = selectAffectedWorkspaces({ project, candidates, changedFiles });
  reporter.printChangedSelection({ label: changedRef.label, total: candidates.length, selection });

  return selection.affected;
}

/** @typedef {typeof import("./reporter.mjs")} Reporter */
/** @typedef {import("./workspaces.mjs").RunnableWorkspace} RunnableWorkspace */

/**
 * @typedef {object} RunConfig
 * @property {string} root absolute
 * @property {string} scriptName
 * @property {boolean} ff
 * @property {string} [junitPath]
 * @property {number} concurrency
 * @property {boolean} changed
 * @property {string} [ref]
 * @property {boolean} watch
 */

/**
 * Aborting `deps.signal` kills the running scripts and rejects with its reason,
 * except after the first run in watch mode, where it stops watching.
 * @param {RunConfig} config
 * @param {{ reporter: Reporter, signal?: AbortSignal }} deps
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

  if (!watch) {
    return { failed: await runOnce({ config, reporter, signal, workspaces }) };
  }

  let failed = false;
  await watchAndRerun({
    project,
    candidates: workspaces,
    signal,
    firstRun: async () => {
      failed = await runOnce({ config, reporter, signal, workspaces });
    },
    rerun: async (affected, changed) => {
      reporter.printWatchRerun(changed, affected);
      failed = (await runOnce({ config, reporter, signal, workspaces: affected })) || failed;
    },
    onGenerated: reporter.printWatchGenerated
  });
  reporter.printWatchStopping();

  return { failed };
}
