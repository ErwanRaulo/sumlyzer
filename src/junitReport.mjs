import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { buildJunitReport } from "./junit.mjs";

const DEFAULT_JUNIT_FILENAME = "junit.xml";

/**
 * @typedef {object} JunitReportOutcome
 * @property {string} destination
 * @property {string[]} missing the workspaces whose own report couldn't be read
 * @property {Error | null} error why the report couldn't be written
 */

/**
 * Gives `callback` a temporary directory for the reports of the workspaces, or null without `junitPath`.
 * @template T
 * @param {string | undefined} junitPath
 * @param {(junitDir: string | null) => Promise<T>} callback
 */
export async function withJunitDir(junitPath, callback) {
  if (!junitPath) {
    return callback(null);
  }

  const junitDir = await mkdtemp(path.join(tmpdir(), "sumlyzer-junit-"));
  try {
    return await callback(junitDir);
  }
  finally {
    await rm(junitDir, { recursive: true, force: true });
  }
}

/** @param {string} dir */
async function readReports(dir) {
  const files = await readdir(dir);
  return Promise.all(files.sort().map((file) => readFile(path.join(dir, file), "utf8")));
}

/** @param {import("./workspaceProcess.mjs").WorkspaceResult[]} results */
async function collectJunitEntries(results) {
  const entries = [];
  const missing = [];

  for (const result of results) {
    if (!result.junitDir) {
      continue;
    }
    try {
      const reports = await readReports(result.junitDir);
      entries.push(...reports.map((xml) => ({ name: result.workspace.name, xml })));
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
