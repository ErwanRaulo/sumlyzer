import { styleText } from "node:util";

/** @typedef {import("./workspaces.mjs").Workspace} Workspace */
/** @typedef {import("./workspaceProcess.mjs").WorkspaceResult} WorkspaceResult */
/** @typedef {import("./runners/nodeTestEvents.mjs").ReportedCounts} ReportedCounts */

const green = (/** @type {string} */ str) => styleText("green", str);
const red = (/** @type {string} */ str) => styleText("red", str);
const blue = (/** @type {string} */ str) => styleText("blue", str);
const dim = (/** @type {string} */ str) => styleText("dim", str);
const bold = (/** @type {string} */ str) => styleText("bold", str);

/** @param {unknown} ms */
export function formatSeconds(ms) {
  const seconds = typeof ms === "number" && Number.isFinite(ms) ? ms / 1000 : 0;
  return `${seconds.toFixed(1)}s`;
}

/**
 * @param {import("./runners/nodeTestEvents.mjs").ReportedFailure[]} failures
 * @returns {string}
 */
export function renderFailureRecap(failures) {
  return failures
    .map(({ name, durationMs, error }) => {
      const header = `✖ ${name} (${Number(durationMs ?? 0).toFixed(1)}ms)`;
      const detail = error?.stack ?? error?.message ?? "";
      return detail ? `${header}\n${detail}` : header;
    })
    .join("\n\n");
}

/** @param {import("./runners/nodeTestEvents.mjs").ReportedOutput[]} testOutputs */
function renderTestOutputs(testOutputs) {
  return testOutputs.map(({ file, text }) => `ℹ output of ${file}\n${text.trimEnd()}`).join("\n\n");
}

/** @param {WorkspaceResult} result */
export function failureRecap({ failures, testOutputs }) {
  return failures.length > 0 ? [renderFailureRecap(failures), renderTestOutputs(testOutputs)].filter(Boolean).join("\n\n") : "";
}

/** @param {WorkspaceResult} result */
function failureDetails(result) {
  return failureRecap(result) || result.output;
}

/**
 * @param {string} name
 * @param {WorkspaceResult} result
 */
export function printWorkspaceResult(name, result) {
  if (result.passed) {
    process.stdout.write(green(`✓ ${name}\n`));
    return;
  }

  process.stdout.write(`\n${bold(red(`✗ ${name} failed`))} ${dim(`(exit code ${result.exitCode})`)}\n`);
  process.stdout.write(failureDetails(result) + "\n\n");
}

/**
 * @param {string} status
 * @param {string} duration
 * @param {ReportedCounts | null} counts
 */
function summaryRow(status, duration, counts) {
  return {
    status,
    duration,
    tests: counts?.tests ?? "-",
    pass: counts?.pass ?? "-",
    fail: counts?.fail ?? "-"
  };
}

// skip/todo/cancelled are rare in practice: a full column of zeros for every
// workspace buries the one row that actually has a nonzero count, so they're
// called out as a footnote instead of living in the table.
/**
 * @param {WorkspaceResult[]} results
 * @param {"skip" | "todo" | "cancelled"} key
 * @param {string} label
 */
function extraCountsFootnote(results, key, label) {
  const entries = results
    .filter(({ counts }) => Number(counts?.[key]) > 0)
    .map(({ workspace, counts }) => `${workspace.name} (${counts?.[key]})`);

  return entries.length > 0 ? `${label}: ${entries.join(", ")}` : null;
}

/**
 * @param {WorkspaceResult[]} results
 * @param {Workspace[]} skipped by --ff
 * @param {Workspace[]} ownReporterConflicts
 */
export function printSummary(results, skipped, ownReporterConflicts) {
  console.log(bold("\nSummary"));

  /** @type {Record<string, ReturnType<typeof summaryRow>>} */
  const rows = {};
  for (const { workspace, passed, durationMs, counts } of results) {
    rows[workspace.name] = summaryRow(passed ? "PASS" : "FAIL", formatSeconds(durationMs), counts);
  }
  for (const workspace of [...skipped, ...ownReporterConflicts]) {
    rows[workspace.name] = summaryRow("SKIPPED", "-", null);
  }

  console.table(rows);

  for (const [key, label] of /** @type {const} */ ([["skip", "skipped tests"], ["todo", "todo tests"], ["cancelled", "cancelled tests"]])) {
    const footnote = extraCountsFootnote(results, key, label);
    if (footnote) {
      console.log(blue(`ℹ ${footnote}`));
    }
  }

  if (skipped.length > 0) {
    console.log(dim(`${skipped.length} workspace(s) skipped (--ff): ${skipped.map((workspace) => workspace.name).join(", ")}`));
  }
  if (ownReporterConflicts.length > 0) {
    console.log(dim(`${ownReporterConflicts.length} workspace(s) skipped (own --test-reporter): ${ownReporterConflicts.map((workspace) => workspace.name).join(", ")}`));
  }
}

/** @param {WorkspaceResult[]} results */
export function reportOutcome(results) {
  const failed = results.filter((result) => !result.passed);

  if (failed.length === 0) {
    console.log(green(`${results.length}/${results.length} workspaces passed.`));
    return;
  }

  console.log(red(`${failed.length}/${results.length} workspace(s) failed:`));
  for (const result of failed) {
    console.log(red(`  ${result.workspace.name}`));
    for (const { name } of result.failures) {
      console.log(dim(`    ✖ ${name}`));
    }
  }
}

/** @param {{ advised: ReturnType<typeof import("./advice.mjs").adviseSingleProcess>, flag: string, scriptName: string }} params */
export function printAdvice({ advised, flag, scriptName }) {
  console.log(bold("\nAdvice"));
  if (advised.length === 0) {
    console.log("No workspace would clearly gain from running its test files in a single process.");
    return;
  }

  console.log(`${advised.length} workspace(s) would likely run faster with their test files in a single process.`);
  console.log(`Add ${flag} to the node --test of their "${scriptName}" script. Estimated test time:`);
  for (const { workspace, durationMs, estimatedMs } of advised) {
    console.log(`  ${workspace.name}: ${formatSeconds(durationMs)} → ${formatSeconds(estimatedMs)}`);
  }
  console.log(dim("The files then share their state, and run one after the other."));
}

/** @param {string} name */
export function printWorkspaceStart(name) {
  process.stdout.write(dim(`running ${name}\n`));
}

/** @param {import("./git.mjs").ChangedRef & { autoDetected: boolean }} changedRef */
export function printChangedRef({ label, reason, autoDetected }) {
  if (autoDetected) {
    console.log(dim(`--changed: no --ref given, comparing against "${label}" (${reason})`));
  }
}

/** @param {{ label: string, total: number, selection: ReturnType<typeof import("./changed.mjs").selectAffectedWorkspaces> }} params */
export function printChangedSelection({ label, total, selection }) {
  if (!selection.hasChanges) {
    console.log(dim(`No changes detected against "${label}".`));
    return;
  }

  const { rootChangeFiles, affected, dependents } = selection;
  if (rootChangeFiles.length > 0) {
    const suffix = rootChangeFiles.length > 1 ? ` (+${rootChangeFiles.length - 1} more)` : "";
    console.log(dim(`--changed: "${rootChangeFiles[0]}"${suffix} is outside every workspace, ignoring`));
  }

  const dependentsNote = dependents.length > 0 ? ` (incl. dependents: ${dependents.join(", ")})` : "";
  console.log(dim(`--changed: running ${affected.length}/${total} workspace(s) with changes since "${label}"${dependentsNote}`));

  if (affected.length === 0) {
    console.log(dim("No eligible workspace changed."));
  }
}

/** @param {import("./junitReport.mjs").JunitReportOutcome} outcome */
export function printJunitReport({ destination, missing, error }) {
  if (missing.length > 0) {
    console.log(dim(`${missing.length} workspace(s) missing from the JUnit report: ${missing.join(", ")}`));
  }
  if (error) {
    console.error(red(`Could not write JUnit report to "${destination}" (${error.message})`));
  }
}

export function printWatchWaiting() {
  console.log(dim("\n[watch] nothing to run yet, waiting for a change.\n"));
}

/**
 * @param {Workspace[]} changed
 * @param {Workspace[]} affected
 */
export function printWatchRerun(changed, affected) {
  const changedNames = changed.map((workspace) => workspace.name).join(", ");
  const affectedNames = affected.map((workspace) => workspace.name).join(", ");
  console.log(dim(`\n[watch] change detected in ${changedNames} → re-running: ${affectedNames}\n`));
}

/** @param {string[]} files */
export function printWatchGenerated(files) {
  const suffix = files.length > 1 ? ` (+${files.length - 1} more)` : "";
  console.log(dim(`\n[watch] "${files[0]}"${suffix} keeps changing during the runs, ignoring it as generated. If you edited it, save it again.\n`));
}

export function printWatchStopping() {
  console.log(dim("\n[watch] stopping.\n"));
}

/**
 * @param {string} scriptName
 * @param {Workspace[]} workspaces
 */
export function printOwnReporterSkips(scriptName, workspaces) {
  for (const workspace of workspaces) {
    console.log(dim(`⊘ ${workspace.name}: skipped, own --test-reporter detected in its "${scriptName}" script`));
  }
}

/**
 * @param {string} scriptName
 * @param {Workspace[]} ownReporterConflicts
 */
export function printNothingToRun(scriptName, ownReporterConflicts) {
  console.log(dim(ownReporterConflicts.length > 0
    ? `All workspaces with a "${scriptName}" script were skipped (own --test-reporter detected).`
    : `No workspace has a "${scriptName}" script.`));
}

/** @param {string} text */
export function printLine(text) {
  console.log(text);
}

/** @param {string} message */
export function printNotice(message) {
  console.info(message);
}

/** @param {import("./errors.mjs").SumlyzerError} error */
export function printFatal(error) {
  if (error.level === "info") {
    console.info(error.message);
    return;
  }
  console.error(red(error.message.split("\n").map((line) => `✗ ${line}`).join("\n")));
}

/** @param {string} junitPath */
export function printNoJunitWritten(junitPath) {
  console.log(dim(`--junit: no report written to "${junitPath}" (no workspace ran)`));
}
