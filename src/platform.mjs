import { spawnSync } from "node:child_process";

/**
 * @typedef {object} Platform
 * @property {boolean} detached whether a script gets its own process group
 * @property {(child: import("node:child_process").ChildProcess, signal: "SIGTERM" | "SIGKILL") => void} killTree
 * @property {(env: NodeJS.ProcessEnv, value: string) => NodeJS.ProcessEnv} withPath
 */

// The shell is the test runner's parent: kill its whole process group,
// otherwise the runner outlives it.
/** @type {Platform} */
export const posix = {
  detached: true,

  killTree(child, signal) {
    try {
      process.kill(-(/** @type {number} */ (child.pid)), signal);
    }
    catch {
      child.kill(signal);
    }
  },

  withPath(env, value) {
    return { ...env, PATH: value };
  }
};

const isPathKey = (/** @type {string} */ key) => key.toUpperCase() === "PATH";

/** @type {Platform} */
export const windows = {
  detached: false,

  // Always forced: Windows has no signals.
  killTree(child) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  },

  // Env names are case-insensitive ("Path"): replace the key instead of adding a duplicate.
  withPath(env, value) {
    const key = Object.keys(env).find(isPathKey) ?? "Path";
    const rest = Object.fromEntries(Object.entries(env).filter(([name]) => !isPathKey(name)));

    return { ...rest, [key]: value };
  }
};

export const currentPlatform = process.platform === "win32" ? windows : posix;
