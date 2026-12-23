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

/**
 * @param {import("./runners/nodeTestEvents.mjs").ReportedCounts} counts
 * @returns {string}
 */
export function renderSummaryText(counts) {
  return [
    `ℹ tests ${counts.tests}`,
    `ℹ pass ${counts.pass}`,
    `ℹ fail ${counts.fail}`,
    `ℹ skipped ${counts.skip}`,
    `ℹ todo ${counts.todo}`,
    `ℹ cancelled ${counts.cancelled}`,
    `ℹ duration_ms ${counts.durationMs}`
  ].join("\n");
}

/** @param {import("./runners/nodeTestEvents.mjs").ReportedOutput[]} testOutputs */
export function renderTestOutputs(testOutputs) {
  return testOutputs.map(({ file, text }) => `ℹ output of ${file}\n${text.trimEnd()}`).join("\n\n");
}

/** @param {WorkspaceResult} result */
function failureRecap({ failures, testOutputs }) {
  return failures.length > 0 ? [renderFailureRecap(failures), renderTestOutputs(testOutputs)].filter(Boolean).join("\n\n") : "";
}

/** @param {WorkspaceResult} result */
function failureDetails(result) {
  return failureRecap(result) || result.output;
}

/** @param {WorkspaceResult} result */
function ciOutput(result) {
  if (!result.counts) {
    return result.output;
  }
  return [renderSummaryText(result.counts), failureRecap(result)].filter(Boolean).join("\n\n");
}

// GitHub Actions: https://docs.github.com/actions/how-tos/write-workflows/choose-what-workflows-do/workflow-commands#grouping-log-lines
/** @param {NodeJS.ProcessEnv} env */
export function githubGroupSyntax(env) {
  if (env.GITHUB_ACTIONS === "true") {
    return {
      start: (/** @type {string} */ title) => `::group::${title}`,
      end: () => "::endgroup::"
    };
  }
  return null;
}

/**
 * @typedef {object} CiGroupSyntax
 * @property {(title: string) => string} start
 * @property {() => string} end
 */

/**
 * @param {string} name
 * @param {Pick<WorkspaceResult, "passed" | "durationMs" | "counts">} result
 */
export function ciGroupTitle(name, result) {
  const seconds = formatSeconds(result.durationMs);
  const countsLabel = result.counts ? ` (${result.counts.pass}/${result.counts.tests} tests)` : "";
  const icon = result.passed ? "✓" : "✗";
  return `${icon} ${name} ${seconds}${countsLabel}`;
}

/**
 * @param {string} name
 * @param {WorkspaceResult} result
 * @param {CiGroupSyntax} ciGroup
 */
function printWorkspaceResultCi(name, result, ciGroup) {
  process.stdout.write(`${ciGroup.start(ciGroupTitle(name, result))}\n`);
  process.stdout.write(`${ciOutput(result) || "(no output captured)"}\n`);
  process.stdout.write(`${ciGroup.end()}\n`);
}

/**
 * @param {string} name
 * @param {WorkspaceResult} result
 * @param {CiGroupSyntax | null} [ciGroup]
 */
export function printWorkspaceResult(name, result, ciGroup = githubGroupSyntax(process.env)) {
  if (ciGroup) {
    printWorkspaceResultCi(name, result, ciGroup);
    return;
  }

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
 * @param {Workspace[]} skipped
 */
export function printSummary(results, skipped) {
  console.log(bold("\nSummary"));

  /** @type {Record<string, ReturnType<typeof summaryRow>>} */
  const rows = {};
  for (const { workspace, passed, durationMs, counts } of results) {
    rows[workspace.name] = summaryRow(passed ? "PASS" : "FAIL", formatSeconds(durationMs), counts);
  }
  for (const workspace of skipped) {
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
