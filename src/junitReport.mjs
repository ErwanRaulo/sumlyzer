import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { buildJunitReport } from "./junit.mjs";

const DEFAULT_JUNIT_FILENAME = "junit.xml";

/**
 * @typedef {object} JunitReportOutcome
 * @property {string} destination
 * @property {string[]} missing the workspaces whose own report couldn't be read
 * @property {Error | null} error why the report couldn't be written
 */

/** @param {import("./workspaceProcess.mjs").WorkspaceResult[]} results */
async function collectJunitEntries(results) {
  /** @type {{ name: string, xml: string }[]} */
  const entries = [];
  /** @type {string[]} */
  const missing = [];

  for (const result of results) {
    if (!result.junitDestPath) {
      continue;
    }
    try {
      entries.push({ name: result.workspace.name, xml: await readFile(result.junitDestPath, "utf8") });
    }
    catch {
      missing.push(result.workspace.name);
    }
  }

  return { entries, missing };
}

/**
 * @param {string} root
 * @param {string} junitPath
 */
async function resolveDestination(root, junitPath) {
  const destination = path.resolve(root, junitPath);
  const isDirectory = await stat(destination).then((stats) => stats.isDirectory(), () => false);

  return isDirectory ? path.join(destination, DEFAULT_JUNIT_FILENAME) : destination;
}

/**
 * @param {string} root
 * @param {string} junitPath
 * @param {import("./workspaceProcess.mjs").WorkspaceResult[]} results
 * @returns {Promise<JunitReportOutcome>}
 */
export async function writeJunitReport(root, junitPath, results) {
  const { entries, missing } = await collectJunitEntries(results);
  const destination = await resolveDestination(root, junitPath);

  try {
    await writeFile(destination, buildJunitReport(entries));
    return { destination, missing, error: null };
  }
  catch (error) {
    return { destination, missing, error: /** @type {Error} */ (error) };
  }
}
