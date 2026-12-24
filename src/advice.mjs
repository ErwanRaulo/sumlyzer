const MIN_SAVED_SHARE = 1 / 3;
const MIN_SAVED_MS = 100;

/**
 * The passing workspaces whose tests would take at least a third less time in a single process,
 * and not just a few ms.
 * @param {import("./workspaceProcess.mjs").WorkspaceResult[]} results
 */
export function adviseSingleProcess(results) {
  const advised = [];
  for (const { workspace, passed, counts, isolationSavingMs } of results) {
    if (passed && counts && isolationSavingMs >= Math.max(MIN_SAVED_MS, counts.durationMs * MIN_SAVED_SHARE)) {
      advised.push({ workspace, durationMs: counts.durationMs, estimatedMs: counts.durationMs - isolationSavingMs });
    }
  }

  return advised;
}
