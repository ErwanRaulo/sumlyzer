import { failureRecap, formatSeconds, printLine } from "./reporter.mjs";

/** @typedef {import("./workspaceProcess.mjs").WorkspaceResult} WorkspaceResult */

// The terminal reporter, except for the functions redefined here.
export * from "./reporter.mjs";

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

/**
 * @param {string} name
 * @param {Pick<WorkspaceResult, "passed" | "durationMs" | "counts">} result
 */
export function groupTitle(name, result) {
  const seconds = formatSeconds(result.durationMs);
  const countsLabel = result.counts ? ` (${result.counts.pass}/${result.counts.tests} tests)` : "";
  const icon = result.passed ? "✓" : "✗";
  return `${icon} ${name} ${seconds}${countsLabel}`;
}

/** @param {WorkspaceResult} result */
function groupContent(result) {
  if (!result.counts) {
    return result.output;
  }
  return [renderSummaryText(result.counts), failureRecap(result)].filter(Boolean).join("\n\n");
}

// https://docs.github.com/actions/how-tos/write-workflows/choose-what-workflows-do/workflow-commands#grouping-log-lines
/**
 * @param {string} name
 * @param {WorkspaceResult} result
 */
export function printWorkspaceResult(name, result) {
  printLine(`::group::${groupTitle(name, result)}`);
  printLine(groupContent(result) || "(no output captured)");
  printLine("::endgroup::");
}
