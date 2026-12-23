import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, cp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { commitAll, git } from "./gitTestHelpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIN = path.join(ROOT, "bin", "sumlyzer.mjs");
const FIXTURE = path.join(ROOT, "test", "watch-fixture");

function spawnWatch(cwd, args) {
  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  delete env.FORCE_COLOR;

  const child = spawn("node", [BIN, "--watch", ...args], { cwd, env });
  let stdout = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });

  return { child, getStdout: () => stdout };
}

const execFileAsync = promisify(execFile);

async function isRunning(pattern) {
  try {
    const { stdout } = await execFileAsync("pgrep", ["-f", pattern]);
    return stdout.trim().length > 0;
  }
  catch {
    return false;
  }
}

function waitFor(predicate, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    (function check() {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error("Timed out waiting for condition"));
        return;
      }
      setTimeout(check, 100);
    })();
  });
}

// File timestamps are a few ms behind the clock: right after a run, an edit would look like a write of its script.
async function editFile(file, content) {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await writeFile(file, content);
}

async function withWatchFixture(fn, { args = [], prepare = async () => {} } = {}) {
  const cwd = await mkdtemp(path.join(tmpdir(), "sumlyzer-watch-"));
  await cp(FIXTURE, cwd, { recursive: true });
  await prepare(cwd);
  const { child, getStdout } = spawnWatch(cwd, args);

  let exited = false;
  const exitPromise = new Promise((resolve) => {
    child.once("exit", (code, signal) => {
      exited = true;
      resolve([code, signal]);
    });
  });

  try {
    await fn({ cwd, child, getStdout, exitPromise });
  }
  finally {
    if (!exited) {
      child.kill("SIGINT");
      await exitPromise;
    }
    await rm(cwd, { recursive: true, force: true });
  }
}

async function commitFixture(cwd) {
  await git(["init", "-q"], cwd);
  await commitAll(cwd, "baseline");
}

const countOf = (text, part) => text.split(part).length - 1;

const SLOW_SCRIPT = 'setTimeout(() => console.log("slow script done"), 1500);\n';

describe("sumlyzer --watch", () => {
  it("re-runs a workspace edited while it was running, once that run is over", async () => {
    await withWatchFixture(async ({ cwd, getStdout }) => {
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));

      await editFile(path.join(cwd, "workspaces/dependent/run.mjs"), SLOW_SCRIPT);
      await waitFor(() => /re-running: dependent/.test(getStdout()));
      await new Promise((resolve) => setTimeout(resolve, 500));
      await editFile(path.join(cwd, "workspaces/dependent/marker.txt"), "edited during the run");

      await waitFor(() => countOf(getStdout(), "re-running: dependent") === 2);
      assert.equal(countOf(getStdout(), "1/1 workspaces passed."), 1, getStdout());
      await waitFor(() => countOf(getStdout(), "1/1 workspaces passed.") === 2);
    });
  });

  it("waits for the current run before re-running another workspace", async () => {
    await withWatchFixture(async ({ cwd, getStdout }) => {
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));

      await editFile(path.join(cwd, "workspaces/dependent/run.mjs"), SLOW_SCRIPT);
      await waitFor(() => /re-running: dependent/.test(getStdout()));
      await editFile(path.join(cwd, "workspaces/base/marker.txt"), "changed");

      await waitFor(() => /re-running: base, dependent/.test(getStdout()));
      assert.equal(countOf(getStdout(), "1/1 workspaces passed."), 1, getStdout());
      // Windows can't delete the directory of a script that is still running.
      await waitFor(() => countOf(getStdout(), "2/2 workspaces passed.") === 2);
    });
  });

  it("re-runs a workspace and its dependents when the dependency changes", async () => {
    await withWatchFixture(async ({ cwd, getStdout }) => {
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));

      await editFile(path.join(cwd, "workspaces/base/marker.txt"), "changed");

      await waitFor(() => /\[watch\] change detected in base .*re-running: base, dependent/.test(getStdout()));
      await waitFor(() => getStdout().split("2/2 workspaces passed.").length - 1 >= 2);
    });
  });

  it("does not loop when a workspace's own test run writes a file inside itself", async () => {
    await withWatchFixture(async ({ cwd, getStdout }) => {
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));

      await editFile(path.join(cwd, "workspaces/base/marker.txt"), "changed");
      await waitFor(() => getStdout().split("2/2 workspaces passed.").length - 1 >= 2);

      // "base"'s own run.mjs writes self-output.txt on every run (simulating coverage-like
      // output); give a feedback loop time to happen before asserting it didn't.
      await new Promise((resolve) => setTimeout(resolve, 1500));

      const changeCount = getStdout().split("[watch] change detected").length - 1;
      assert.equal(changeCount, 1, `expected exactly one re-run, got ${changeCount}:\n${getStdout()}`);
    });
  });

  it("only re-runs the changed workspace when nothing depends on it", async () => {
    await withWatchFixture(async ({ cwd, getStdout }) => {
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));

      await editFile(path.join(cwd, "workspaces/dependent/marker.txt"), "changed");

      await waitFor(() => /\[watch\] change detected in dependent /.test(getStdout()));
      await waitFor(() => getStdout().split("1/1 workspaces passed.").length - 1 >= 1);

      const watchLines = getStdout().match(/\[watch\][^\n]*/g) ?? [];
      assert.ok(watchLines.some((line) => /re-running: dependent$/.test(line)));
      assert.ok(watchLines.every((line) => !line.includes("re-running: base")));
    });
  });

  it("with --changed, also re-runs the workspaces that weren't changed at startup", async () => {
    await withWatchFixture(async ({ cwd, getStdout }) => {
      await waitFor(() => /1\/1 workspaces passed\./.test(getStdout()));
      assert.doesNotMatch(getStdout(), /running base/);

      await editFile(path.join(cwd, "workspaces/base/run.mjs"), "");

      await waitFor(() => /\[watch\] change detected in base .*re-running: base, dependent/.test(getStdout()));
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));
    }, {
      args: ["--changed"],
      prepare: async (cwd) => {
        await commitFixture(cwd);
        await editFile(path.join(cwd, "workspaces/dependent/marker.txt"), "changed");
      }
    });
  });

  it("with --changed, waits for a change when there is none at startup", async () => {
    await withWatchFixture(async ({ cwd, getStdout }) => {
      await waitFor(() => /\[watch\] nothing to run yet, waiting for a change\./.test(getStdout()));

      await editFile(path.join(cwd, "workspaces/dependent/marker.txt"), "changed");

      await waitFor(() => /re-running: dependent/.test(getStdout()));
      await waitFor(() => /1\/1 workspaces passed\./.test(getStdout()));
    }, { args: ["--changed", "--ref", "HEAD"], prepare: commitFixture });
  });

  it("stops cleanly on SIGINT", { skip: process.platform === "win32" && "no POSIX signals on Windows" }, async () => {
    await withWatchFixture(async ({ child, getStdout, exitPromise }) => {
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));

      child.kill("SIGINT");
      const [code] = await exitPromise;

      assert.equal(code, 0);
      assert.match(getStdout(), /\[watch\] stopping\./);
    });
  });

  it("stops cleanly on SIGINT during a re-run, killing the script it was running", { skip: process.platform === "win32" && "no POSIX signals on Windows" }, async () => {
    await withWatchFixture(async ({ cwd, child, getStdout, exitPromise }) => {
      await waitFor(() => /2\/2 workspaces passed\./.test(getStdout()));

      const marker = `sumlyzer-watch-rerun-${process.pid}-${Date.now()}`;
      await editFile(
        path.join(cwd, "workspaces/dependent/run.mjs"),
        // The marker is on the command line, for pgrep, of a process the script itself starts.
        `import { spawn } from "node:child_process";\nspawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "${marker}"], { stdio: "inherit" });\n`
      );
      await waitFor(() => /re-running: dependent/.test(getStdout()));
      const deadline = Date.now() + 10_000;
      while (!(await isRunning(marker)) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(await isRunning(marker), "the re-run's script never started");

      child.kill("SIGINT");
      const [code] = await exitPromise;

      assert.equal(code, 0);
      assert.match(getStdout(), /\[watch\] stopping\./);
      assert.doesNotMatch(getStdout(), /dependent failed/);
      assert.equal(await isRunning(marker), false);
    });
  });
});
