import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { access, appendFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { availableParallelism } from "node:os";

import { assertWellFormedXml } from "./xmlAssertions.mjs";
import { git, commitAll, copyFixture, withTempDir } from "./gitTestHelpers.mjs";

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIN = path.join(ROOT, "bin", "sumlyzer.mjs");

const TEST_PATH = path.join(ROOT, "test");
const PROJECT_WITH_WORKSPACES = path.join(TEST_PATH, "workspaces-fixture");
const PROJECT_WITHOUT_WORKSPACES = path.join(TEST_PATH, "no-workspaces-fixture");
const RUN_FIXTURE = path.join(TEST_PATH, "run-fixture");
const NO_ELIGIBLE_FIXTURE = path.join(TEST_PATH, "no-eligible-fixture");
const EMPTY_WORKSPACES_FIXTURE = path.join(TEST_PATH, "empty-workspaces-fixture");
const JUNIT_FIXTURE = path.join(TEST_PATH, "junit-fixture");
const OWN_REPORTER_FIXTURE = path.join(TEST_PATH, "own-reporter-fixture");
const ALL_OWN_REPORTER_FIXTURE = path.join(TEST_PATH, "all-own-reporter-fixture");
const INVALID_JSON_FIXTURE = path.join(TEST_PATH, "invalid-json-fixture");
const GLOB_WORKSPACES_FIXTURE = path.join(TEST_PATH, "glob-workspaces-fixture");
const INTERRUPT_FIXTURE = path.join(TEST_PATH, "interrupt-fixture");
const INTERRUPT_MARKER = "sumlyzer-interrupt-fixture-marker";
const CHANGED_FIXTURE = path.join(TEST_PATH, "changed-fixture");
const CHANGED_DEPENDENTS_FIXTURE = path.join(TEST_PATH, "changed-dependents-fixture");
const LAUNCH_ERROR_FIXTURE = path.join(TEST_PATH, "launch-error-fixture");
const LIFECYCLE_HOOKS_FIXTURE = path.join(TEST_PATH, "lifecycle-hooks-fixture");
const BIN_RESOLUTION_FIXTURE = path.join(TEST_PATH, "bin-resolution-fixture");
const COUNT_POLLUTION_FIXTURE = path.join(TEST_PATH, "count-pollution-fixture");
const NPM_ENV_FIXTURE = path.join(TEST_PATH, "npm-env-fixture");
const FF_FIXTURE = path.join(TEST_PATH, "ff-fixture");
const SPACES_FIXTURE = path.join(TEST_PATH, "spaces-fixture");

async function pgrepMatches(pattern) {
  try {
    const { stdout } = await execFileAsync("pgrep", ["-f", pattern]);
    return stdout.trim().length > 0;
  }
  catch {
    // pgrep exits 1 (no stdout) when nothing matches.
    return false;
  }
}

async function waitUntil(predicate, { timeoutMs = 5000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error("waitUntil: condition was never met within the timeout");
}

// Spawns command/args, resolving `ready` once `marker` shows up in stdout.
function spawnAndWaitForOutput(command, args, options, marker) {
  const child = spawn(command, args, options);
  const output = { stdout: "", stderr: "" };
  child.stderr?.on("data", (chunk) => { output.stderr += chunk; });

  const ready = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.stdout.on("data", (chunk) => {
      output.stdout += chunk;
      if (output.stdout.includes(marker)) {
        resolve();
      }
    });
  });

  return { child, output, ready };
}

// Copied to a scratch dir because the "vanishes before launch" test below
// deletes vanishing-ws's directory: running this in place would permanently
// delete part of the fixture from the repo itself.
async function launchErrorFixture() {
  return copyFixture(LAUNCH_ERROR_FIXTURE, "sumlyzer-launch-error-");
}

async function gitFixture(fixture = CHANGED_FIXTURE) {
  const dir = await copyFixture(fixture, "sumlyzer-changed-");

  await git(["init", "-q"], dir);
  await commitAll(dir, "baseline");
  const { stdout: baseline } = await git(["rev-parse", "HEAD"], dir);

  return { dir, baseline: baseline.trim() };
}

// Independent of how the suite runs: no CI fold markers (GITHUB_ACTIONS), no ANSI
// codes (FORCE_COLOR), no npm_* vars from `npm test` itself.
function isolatedEnv(overrides) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("npm_package_") && !key.startsWith("npm_lifecycle_"))
  );
  delete env.GITHUB_ACTIONS;
  delete env.FORCE_COLOR;

  return { ...env, ...overrides };
}

async function runCli(args, cwd, env) {
  try {
    const { stdout, stderr } = await execFileAsync("node", [BIN, ...args], { cwd, env: isolatedEnv(env) });
    return { stdout, stderr, code: 0 };
  }
  catch (error) {
    return { stdout: error.stdout, stderr: error.stderr, code: error.code };
  }
}

describe("sumlyzer CLI behaviors", () => {
  it("--help prints usage and exits 0", async () => {
    const { stdout } = await execFileAsync("node", [BIN, "--help"], { cwd: PROJECT_WITH_WORKSPACES });

    assert.match(stdout, /sumlyzer \[options\]/);
    assert.match(stdout, /--script <name>/);
    assert.match(stdout, /--ff/);
    assert.match(stdout, /--junit <path>/);
    assert.match(stdout, /-c, --concurrency <n>/);
    assert.match(stdout, /--changed\b/);
    assert.match(stdout, /--ref <ref>/);
    assert.match(stdout, /-w, --watch/);
    assert.match(stdout, /-v, --version/);
    assert.match(stdout, /-h, --help/);
  });

  it("-h is the same as --help", async () => {
    const [full, short] = await Promise.all([
      execFileAsync("node", [BIN, "--help"], { cwd: PROJECT_WITH_WORKSPACES }),
      execFileAsync("node", [BIN, "-h"], { cwd: PROJECT_WITH_WORKSPACES })
    ]);

    assert.equal(short.stdout, full.stdout);
  });

  it("-c is the same as --concurrency", async () => {
    // Stays within availableParallelism() so the value isn't clamped on small machines.
    const concurrency = Math.min(2, availableParallelism());
    const [long, short] = await Promise.all([
      execFileAsync("node", [BIN, "--help", "--concurrency", String(concurrency)], { cwd: PROJECT_WITH_WORKSPACES }),
      execFileAsync("node", [BIN, "--help", "-c", String(concurrency)], { cwd: PROJECT_WITH_WORKSPACES })
    ]);

    assert.equal(short.stdout, long.stdout);
    assert.match(long.stdout, concurrency > 1 ? new RegExp(`${concurrency} at a time`) : /one by one/);
  });

  it("--concurrency above availableParallelism() is clamped down", async () => {
    const max = availableParallelism();
    const { stdout } = await execFileAsync("node", [BIN, "--help", "--concurrency", String(max + 100)], { cwd: PROJECT_WITH_WORKSPACES });

    assert.match(stdout, new RegExp(`exceeds the available parallelism \\(${max}\\), clamping to ${max}\\.`));
    assert.match(stdout, new RegExp(`${max} at a time`));
  });

  it("reflects --script in the help text instead of the \"test\" default", async () => {
    const { stdout } = await execFileAsync("node", [BIN, "--help", "--script", "check"], { cwd: PROJECT_WITH_WORKSPACES });

    assert.match(stdout, /"check" script/);
  });

  it("prints a friendly message for an unknown flag instead of a stack trace", async () => {
    await assert.rejects(
      execFileAsync("node", [BIN, "--unknown-flag"], { cwd: PROJECT_WITH_WORKSPACES }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stdout, /Unknown option '--unknown-flag'/);
        assert.match(error.stdout, /sumlyzer --help/);
        assert.doesNotMatch(error.stdout, /at ModuleJob|node:internal/);
        return true;
      }
    );
  });

  it("--version prints the package version and exits 0", async () => {
    const { version } = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
    const { stdout } = await execFileAsync("node", [BIN, "--version"], { cwd: PROJECT_WITH_WORKSPACES });

    assert.equal(stdout, `${version}\n`);
  });

  it("-v is the same as --version", async () => {
    const [full, short] = await Promise.all([
      execFileAsync("node", [BIN, "--version"], { cwd: PROJECT_WITH_WORKSPACES }),
      execFileAsync("node", [BIN, "-v"], { cwd: PROJECT_WITH_WORKSPACES })
    ]);

    assert.equal(short.stdout, full.stdout);
  });

  it("prints a friendly message instead of a stack trace when there is no package.json", async () => {
    await withTempDir("sumlyzer-no-package-json-", async (dir) => {
      const { stdout, stderr, code } = await runCli([], dir);

      assert.equal(code, 1);
      assert.match(stderr, /No package\.json found in .+\. Run sumlyzer from the root of an npm workspaces project\./);
      assert.doesNotMatch(stdout + stderr, /ENOENT|at readJson|node:internal/);
    });
  });

  it("prints a friendly message instead of a stack trace when the root package.json is invalid", async () => {
    await withTempDir("sumlyzer-invalid-root-", async (dir) => {
      await writeFile(path.join(dir, "package.json"), "{ not json");
      const { stdout, stderr, code } = await runCli([], dir);

      assert.equal(code, 1);
      assert.match(stderr, /could not read the root package\.json \(/);
      assert.doesNotMatch(stdout + stderr, /SyntaxError: .*\n\s+at |node:internal/);
    });
  });

  it("prints a friendly message if project does not have any workspaces", async () => {
    await assert.rejects(
      execFileAsync("node", [BIN], { cwd: PROJECT_WITHOUT_WORKSPACES }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stdout, /Your project does not have any workspaces./);
        assert.doesNotMatch(error.stdout, /Summary /);
        return true;
      }
    );

  });

  it("treats an explicit empty workspaces array the same as a missing one", async () => {
    await assert.rejects(
      execFileAsync("node", [BIN], { cwd: EMPTY_WORKSPACES_FIXTURE }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stdout, /Your project does not have any workspaces./);
        assert.doesNotMatch(error.stdout, /Summary/);
        return true;
      }
    );
  });

  it("accepts the object form of \"workspaces\", like npm", async () => {
    await withTempDir("sumlyzer-object-workspaces-", async (dir) => {
      await cp(GLOB_WORKSPACES_FIXTURE, dir, { recursive: true });
      await writeFile(path.join(dir, "package.json"), JSON.stringify({ workspaces: { packages: ["workspaces/pass-*"] } }));

      const { stdout, code } = await runCli([], dir);

      assert.equal(code, 0);
      assert.match(stdout, /2\/2 workspaces passed\./);
    });
  });

  it("prints a friendly message when the object form of \"workspaces\" lists no packages", async () => {
    await withTempDir("sumlyzer-object-workspaces-", async (dir) => {
      await writeFile(path.join(dir, "package.json"), JSON.stringify({ workspaces: {} }));

      const { stdout, code } = await runCli([], dir);

      assert.equal(code, 1);
      assert.match(stdout, /does not have any workspaces/);
    });
  });

  it("prints a friendly message instead of a stack trace for a stray positional argument", async () => {
    await assert.rejects(
      execFileAsync("node", [BIN, "foo"], { cwd: PROJECT_WITH_WORKSPACES }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stdout, /does not take positional arguments/);
        assert.match(error.stdout, /sumlyzer --help/);
        assert.doesNotMatch(error.stdout, /at ModuleJob|node:internal/);
        return true;
      }
    );
  });

  it("prints a friendly message instead of a stack trace when --script is missing its value", async () => {
    await assert.rejects(
      execFileAsync("node", [BIN, "--script"], { cwd: PROJECT_WITH_WORKSPACES }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stdout, /argument missing/);
        assert.match(error.stdout, /sumlyzer --help/);
        assert.doesNotMatch(error.stdout, /at ModuleJob|node:internal/);
        return true;
      }
    );
  });

  // Every invalid value is covered by cliArgs.spec.mjs; this checks the CLI wiring.
  it("prints a friendly message instead of a stack trace for an invalid --concurrency", async () => {
    await assert.rejects(
      execFileAsync("node", [BIN, "--concurrency", "abc"], { cwd: PROJECT_WITH_WORKSPACES }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stdout, /--concurrency must be a positive integer/);
        assert.match(error.stdout, /sumlyzer --help/);
        assert.doesNotMatch(error.stdout, /at ModuleJob|node:internal/);
        return true;
      }
    );
  });

  it("rejects --watch combined with --junit instead of starting an unclear run", async () => {
    await assert.rejects(
      execFileAsync("node", [BIN, "--watch", "--junit", "report.xml"], { cwd: PROJECT_WITH_WORKSPACES }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stdout, /--watch and --junit can't be combined/);
        assert.match(error.stdout, /sumlyzer --help/);
        assert.doesNotMatch(error.stdout, /at ModuleJob|node:internal/);
        return true;
      }
    );
  });
});

describe("sumlyzer run behavior", () => {
  it("runs every eligible workspace, reports pass/fail per workspace and an overall summary", async () => {
    const { stdout, code } = await runCli([], RUN_FIXTURE);

    assert.equal(code, 1);

    // custom-script-ws has no "test" script: it never runs and is never mentioned.
    assert.doesNotMatch(stdout, /custom-script-ws/);

    assert.match(stdout, /running fail-ws/);
    assert.match(stdout, /✗ fail-ws failed/);
    assert.match(stdout, /✖ some assertion/);
    assert.match(stdout, /✖ another assertion/);

    assert.match(stdout, /✓ pass-ws/);
    assert.match(stdout, /✓ custom-runner-ws/);

    // no --ff: all three eligible workspaces ran, none skipped.
    assert.doesNotMatch(stdout, /SKIPPED/);
    assert.match(stdout, /1\/3 workspace\(s\) failed:/);
  });

  it("resolves \"workspaces\" glob patterns to their actual matching directories, honoring \"!\" exclusions", async () => {
    const { stdout, code } = await runCli([], GLOB_WORKSPACES_FIXTURE);

    assert.equal(code, 0);
    assert.match(stdout, /running pass-a/);
    assert.match(stdout, /running pass-b/);
    assert.match(stdout, /✓ pass-a/);
    assert.match(stdout, /✓ pass-b/);

    // "!workspaces/excluded-ws" must exclude it from the "workspaces/*" match entirely.
    assert.doesNotMatch(stdout, /excluded-ws/);
    assert.match(stdout, /2\/2 workspaces passed/);
  });

  it("--ff stops at the first failing workspace and marks the rest as skipped", async () => {
    const { stdout, code } = await runCli(["--ff"], RUN_FIXTURE);

    assert.equal(code, 1);
    assert.match(stdout, /running fail-ws/);
    assert.doesNotMatch(stdout, /running pass-ws/);
    assert.doesNotMatch(stdout, /running custom-runner-ws/);
    assert.match(stdout, /2 workspace\(s\) skipped \(--ff\): pass-ws, custom-runner-ws/);
    assert.match(stdout, /1\/1 workspace\(s\) failed:/);

    // regression guard: a workspace that never ran must not also be listed as PASS.
    assert.doesNotMatch(stdout, /pass-ws\W+PASS/);
  });

  it("--concurrency runs every eligible workspace regardless of completion order", async () => {
    const { stdout, code } = await runCli(["--concurrency", "3"], RUN_FIXTURE);

    assert.equal(code, 1);

    assert.match(stdout, /running fail-ws/);
    assert.match(stdout, /running pass-ws/);
    assert.match(stdout, /running custom-runner-ws/);

    assert.match(stdout, /✗ fail-ws failed/);
    assert.match(stdout, /✖ some assertion/);
    assert.match(stdout, /✖ another assertion/);
    assert.match(stdout, /✓ pass-ws/);
    assert.match(stdout, /✓ custom-runner-ws/);

    assert.doesNotMatch(stdout, /SKIPPED/);
    assert.match(stdout, /1\/3 workspace\(s\) failed:/);
  });

  it("--ff with --concurrency only skips workspaces that never started", async () => {
    const { stdout, code } = await runCli(["--ff", "--concurrency", "2"], RUN_FIXTURE);

    assert.equal(code, 1);

    assert.match(stdout, /running fail-ws/);
    assert.match(stdout, /✗ fail-ws failed/);
    assert.match(stdout, /1\/\d workspace\(s\) failed:\n {2}fail-ws/);

    const ranMatch = stdout.match(/\d+\/(\d+) workspace\(s\) failed:/);
    const skippedMatch = stdout.match(/(\d+) workspace\(s\) skipped \(--ff\)/);
    const ranCount = Number(ranMatch[1]);
    const skippedCount = skippedMatch ? Number(skippedMatch[1]) : 0;

    assert.equal(ranCount + skippedCount, 3);
  });

  it("--ff stops at the first failing test, along with the workspaces already running", async () => {
    const slowTestMs = 30_000;
    const start = Date.now();
    const { stdout, code } = await runCli(["--ff", "--concurrency", "2"], FF_FIXTURE, { SLOW_TEST_MS: String(slowTestMs) });

    assert.equal(code, 1);
    assert.ok(Date.now() - start < slowTestMs);

    assert.match(stdout, /running slow-ws/);
    assert.match(stdout, /✖ first failure .*\nError: boom/);
    assert.match(stdout, /printed before failing/);
    assert.doesNotMatch(stdout, /second failure/);
    assert.match(stdout, /1 workspace\(s\) skipped \(--ff\): slow-ws/);
    assert.match(stdout, /1\/1 workspace\(s\) failed:/);
  });

  it("--ff with --junit lets the running workspaces finish, for a complete report", async () => {
    await withTempDir("sumlyzer-ff-junit-", async (outDir) => {
      const outFile = path.join(outDir, "report.xml");
      const { stdout, code } = await runCli(["--ff", "-c", "2", "--junit", outFile], FF_FIXTURE, { SLOW_TEST_MS: "10" });

      assert.equal(code, 1);
      assert.match(stdout, /✓ slow-ws/);

      const report = await readFile(outFile, "utf8");
      assertWellFormedXml(report);
      assert.match(report, /first failure/);
      assert.match(report, /second failure/);
    });
  });

  it("--advice lists the workspaces that would gain from a single process, without changing the outcome", async () => {
    await withTempDir("sumlyzer-advice-", async (dir) => {
      const writeWorkspace = async (name, script) => {
        const wsDir = path.join(dir, "workspaces", name);
        await mkdir(path.join(wsDir, "test"), { recursive: true });
        await writeFile(path.join(wsDir, "package.json"), JSON.stringify({ name, scripts: { test: script } }));
        // Slow to load, not to run.
        await writeFile(path.join(wsDir, "slow.mjs"), "await new Promise((resolve) => setTimeout(resolve, 500));\n");
        for (let i = 0; i < 3; i++) {
          await writeFile(path.join(wsDir, "test", `${i}.spec.mjs`), 'import "../slow.mjs";\nimport { test } from "node:test";\ntest("ok", () => {});\n');
        }
      };
      await writeFile(path.join(dir, "package.json"), JSON.stringify({ workspaces: ["workspaces/*"] }));
      await writeWorkspace("many-starts", "node --test --test-concurrency=1");
      await writeWorkspace("single-file", "node --test test/0.spec.mjs");

      const { stdout, code } = await runCli(["--advice"], dir);
      assert.equal(code, 0);
      const advice = stdout.split("\nAdvice\n")[1];
      assert.match(advice, /1 workspace\(s\) would likely run faster/);
      assert.match(advice, /-test-isolation=none/);
      assert.match(advice, /many-starts: \d+\.\ds → \d+\.\ds/);
      assert.doesNotMatch(advice, /single-file/);

      const withoutAdvice = await runCli([], dir);
      assert.doesNotMatch(withoutAdvice.stdout, /Advice/);
    });
  });

  it("on GitHub Actions, shows the failure rather than raw events for a workspace stopped by --ff", async () => {
    const { stdout } = await runCli(["--ff"], FF_FIXTURE, { GITHUB_ACTIONS: "true", SLOW_TEST_MS: "30000" });

    assert.match(stdout, /::group::✗ fail-ws/);
    assert.match(stdout, /✖ first failure/);
    assert.doesNotMatch(stdout, /"type":"test:/);
  });

  it("on GitHub Actions, folds each workspace's full output behind group/endgroup instead of the plain format", async () => {
    const { stdout, code } = await runCli([], RUN_FIXTURE, { GITHUB_ACTIONS: "true" });

    assert.equal(code, 1);

    assert.match(stdout, /::group::✓ pass-ws.*\(3\/3 tests\)/);
    assert.match(stdout, /ℹ tests 3/); 
    assert.match(stdout, /::group::✗ fail-ws.*\(2\/4 tests\)/);
    assert.match(stdout, /✖ some assertion \(\d+(\.\d+)?ms\)/);
    assert.match(stdout, /::endgroup::/);

    // the plain-format markers must NOT appear.
    assert.doesNotMatch(stdout, /✗ fail-ws failed/);
  });

  it("--script switches which npm script is run and re-applies eligibility filtering", async () => {
    const { stdout, code } = await runCli(["--script", "verify"], RUN_FIXTURE);

    assert.equal(code, 0);
    assert.match(stdout, /running custom-script-ws/);
    assert.match(stdout, /✓ custom-script-ws/);

    // workspaces without a "verify" script are excluded entirely.
    assert.doesNotMatch(stdout, /fail-ws/);
    assert.doesNotMatch(stdout, /pass-ws/);
    assert.doesNotMatch(stdout, /custom-runner-ws/);
    assert.match(stdout, /1\/1 workspaces passed\./);
  });

  it("--junit warns when a workspace's script never produced a junit file (e.g. --script isn't node:test)", async () => {
    await withTempDir("sumlyzer-junit-cli-", async (outDir) => {
      const outFile = path.join(outDir, "report.xml");
      const { stdout, code } = await runCli(["--script", "verify", "--junit", outFile], RUN_FIXTURE);

      assert.equal(code, 0);
      assert.match(stdout, /1 workspace\(s\) missing from the JUnit report: custom-script-ws/);

      const report = await readFile(outFile, "utf8");
      assertWellFormedXml(report);
    });
  });

  it("prints a clear message and exits 0 when no workspace has the target script, instead of crashing", async () => {
    const { stdout, code } = await runCli([], NO_ELIGIBLE_FIXTURE);

    assert.equal(code, 0);
    assert.match(stdout, /No workspace has a "test" script\./);
    assert.doesNotMatch(stdout, /Your project does not have any workspaces\./);
    assert.doesNotMatch(stdout, /workspaces passed/);
  });

  it("reports every workspace with invalid JSON in its package.json and exits before running anything", async () => {
    const { stdout, stderr, code } = await runCli([], INVALID_JSON_FIXTURE);

    assert.equal(code, 1);
    assert.match(stderr, /✗ broken-ws: could not read its package\.json/);
    assert.match(stderr, /✗ broken-ws-2: could not read its package\.json/);
    // npm resolves every workspace up front, so nothing can run until the JSON is fixed.
    assert.doesNotMatch(stdout, /running pass-ws/);
    assert.doesNotMatch(stdout, /workspaces passed/);
  });

  it("stops scheduling and reports the workspace when spawning its script fails", async () => {
    const dir = await launchErrorFixture();
    const { child, output, ready } = spawnAndWaitForOutput("node", [BIN, "--concurrency", "1"], { cwd: dir }, "running present-ws");
    await ready;

    await rm(path.join(dir, "workspaces", "vanishing-ws"), { recursive: true, force: true });

    const code = await new Promise((resolve) => child.on("close", resolve));

    assert.equal(code, 1);
    assert.match(output.stderr, /✗ vanishing-ws: could not launch "test" \(spawn.*ENOENT\)/);

    // the launch error aborts the whole run: nothing scheduled after it runs.
    assert.match(output.stdout, /running present-ws/);
    assert.match(output.stdout, /running vanishing-ws/);
    assert.doesNotMatch(output.stdout, /running after-ws/);
    assert.doesNotMatch(output.stdout, /workspace\(s\) failed/);
  });

  it("resolves a script's own node_modules/.bin, falling back to the root's for hoisted bins", async () => {
    const { stdout } = await runCli([], BIN_RESOLUTION_FIXTURE);

    const [, hoistedBlock, localBlock] = stdout.split(/✗ (?:hoisted|local)-bin-ws failed/);

    // hoisted-bin-ws has no .bin of its own: it must reach the root's node_modules/.bin.
    assert.match(hoistedBlock, /shared-bin-ran-from-root/);

    // local-bin-ws ships its own same-named bin, which must win over the root's.
    assert.match(localBlock, /shared-bin-ran-from-local-bin-ws/);
    assert.doesNotMatch(localBlock, /shared-bin-ran-from-root/);
  });

  it("chains pretest/posttest around the main script, matching npm run's own short-circuit semantics", async () => {
    await withTempDir("sumlyzer-lifecycle-", async (markerDir) => {
      const { stdout, code } = await runCli([], LIFECYCLE_HOOKS_FIXTURE, { LIFECYCLE_MARKER_DIR: markerDir });

      assert.equal(code, 1);

      // hooks-pass-ws: pretest, test and posttest all actually ran.
      await assert.doesNotReject(access(path.join(markerDir, "pretest")));
      await assert.doesNotReject(access(path.join(markerDir, "test")));
      await assert.doesNotReject(access(path.join(markerDir, "posttest")));

      // pretest-fails-ws: a failing pretest blocks the main script entirely.
      assert.match(stdout, /pretest-fails-ws-pretest-ran/);
      assert.doesNotMatch(stdout, /pretest-fails-ws-test-should-not-run/);
      assert.match(stdout, /✗ pretest-fails-ws failed/);

      // posttest-fails-ws: the main script passed, but a failing posttest still
      // fails the workspace overall.
      assert.match(stdout, /posttest-fails-ws-test-ran/);
      assert.match(stdout, /posttest-fails-ws-posttest-ran/);
      assert.match(stdout, /✗ posttest-fails-ws failed/);
    });
  });

  it("runs a workspace whose path contains a space, with its JUnit report", async () => {
    await withTempDir("sumlyzer spaces ", async (dir) => {
      const reportPath = path.join(dir, "report.xml");
      const { stdout, code } = await runCli(["--junit", reportPath], SPACES_FIXTURE);

      assert.equal(code, 0);
      assert.match(stdout, /✓ my app/);
      assert.match(await readFile(reportPath, "utf8"), /<testcase name="runs from a directory with a space"/);
    });
  });

  it("exposes the same npm_package_* and npm_lifecycle_* variables to each phase as npm run", async () => {
    await withTempDir("sumlyzer-npm-env-", async (dir) => {
      // As if launched from the root's own npm script.
      const parentEnv = { npm_package_name: "npm-env-fixture", npm_package_version: "9.9.9", npm_lifecycle_event: "test:all" };
      const npmDir = path.join(dir, "npm");
      const sumlyzerDir = path.join(dir, "sumlyzer");
      await Promise.all([mkdir(npmDir), mkdir(sumlyzerDir)]);

      await execFileAsync("npm", ["test", "-w", "env-ws"], {
        cwd: NPM_ENV_FIXTURE,
        env: isolatedEnv({ ...parentEnv, NPM_ENV_MARKER_DIR: npmDir }),
        shell: process.platform === "win32"
      });
      const { code } = await runCli([], NPM_ENV_FIXTURE, { ...parentEnv, NPM_ENV_MARKER_DIR: sumlyzerDir });
      assert.equal(code, 0);

      for (const event of ["pretest", "test", "posttest"]) {
        const readVars = async (markerDir) => JSON.parse(await readFile(path.join(markerDir, `${event}.json`), "utf8"));
        const [npmVars, sumlyzerVars] = await Promise.all([readVars(npmDir), readVars(sumlyzerDir)]);

        assert.equal(npmVars.npm_package_name, "env-ws");
        assert.deepEqual(sumlyzerVars, npmVars);
      }
    });
  });

  it("doesn't let a posttest that also runs node --test overwrite the main script's own counts", async () => {
    const { stdout, code } = await runCli([], COUNT_POLLUTION_FIXTURE);

    assert.equal(code, 0);
    // count-pollution-ws's main "test" script has 5 passing tests; its "posttest" is a
    // separate, unrelated 1-test node --test check. Only the main script's own counts
    // should end up in the summary table.
    assert.match(stdout, /│ count-pollution-ws +│ 'PASS' +│ [^│]+│ 5 +│ 5 +│ 0 +│/);
  });

  it("kills the underlying test process on SIGINT instead of leaving it orphaned", { skip: process.platform === "win32" && "no POSIX signals on Windows" }, async () => {
    const { child, ready } = spawnAndWaitForOutput("node", [BIN], { cwd: INTERRUPT_FIXTURE }, "running slow-ws");
    await ready;

    // "running slow-ws" is printed before the actual npm/node process chain is spawned,
    // so poll until the grandchild is genuinely alive instead of racing it.
    await waitUntil(() => pgrepMatches(INTERRUPT_MARKER));

    const exitPromise = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
    child.kill("SIGINT");
    const code = await exitPromise;

    assert.equal(code, 130);

    await waitUntil(async () => !(await pgrepMatches(INTERRUPT_MARKER)));
  });

  it("kills a script that ignores SIGTERM on SIGINT", { skip: process.platform === "win32" && "no POSIX signals on Windows" }, async () => {
    await withTempDir("sumlyzer-stubborn-", async (dir) => {
      const marker = `sumlyzer-stubborn-${process.pid}-${Date.now()}`;
      await writeFile(path.join(dir, "package.json"), JSON.stringify({ workspaces: ["ws"] }));
      await mkdir(path.join(dir, "ws"));
      await writeFile(path.join(dir, "ws/package.json"), JSON.stringify({ scripts: { test: `node stubborn.mjs ${marker}` } }));
      await writeFile(path.join(dir, "ws/stubborn.mjs"), `import { writeFileSync } from "node:fs";
        process.on("SIGTERM", () => {});
        setTimeout(() => {}, 30_000);
        writeFileSync("ready", "");`);

      const child = spawn("node", [BIN], { cwd: dir });
      const exited = new Promise((resolve) => child.on("exit", resolve));
      await waitUntil(() => access(path.join(dir, "ws/ready")).then(() => true, () => false));
      child.kill("SIGINT");

      assert.equal(await exited, 130);
      await waitUntil(async () => !(await pgrepMatches(marker)));
    });
  });

  it("skips a workspace whose own script sets --test-reporter, instead of colliding with sumlyzer's", async () => {
    const { stdout, code } = await runCli([], OWN_REPORTER_FIXTURE);

    assert.equal(code, 0);
    assert.match(stdout, /⊘ own-reporter-ws: skipped, own --test-reporter detected in its "test" script/);
    assert.doesNotMatch(stdout, /running own-reporter-ws/);
    assert.match(stdout, /1\/1 workspaces passed\./);
  });

  it("lists the workspaces skipped for their own reporter in the summary", async () => {
    const { stdout } = await runCli([], OWN_REPORTER_FIXTURE);
    const summary = stdout.slice(stdout.indexOf("Summary"));

    assert.match(summary, /own-reporter-ws\s*│\s*'SKIPPED'/);
    assert.match(summary, /3 workspace\(s\) skipped \(own --test-reporter\): own-reporter-ws, pretest-reporter-ws, posttest-reporter-ws/);
  });

  it("also skips a workspace whose pretest (not the main script) sets --test-reporter", async () => {
    const { stdout, code } = await runCli([], OWN_REPORTER_FIXTURE);

    assert.equal(code, 0);
    assert.match(stdout, /⊘ pretest-reporter-ws: skipped, own --test-reporter detected in its "test" script/);
    assert.doesNotMatch(stdout, /running pretest-reporter-ws/);
  });

  it("also skips a workspace whose posttest (not the main script) sets --test-reporter", async () => {
    const { stdout, code } = await runCli([], OWN_REPORTER_FIXTURE);

    assert.equal(code, 0);
    assert.match(stdout, /⊘ posttest-reporter-ws: skipped, own --test-reporter detected in its "test" script/);
    assert.doesNotMatch(stdout, /running posttest-reporter-ws/);
  });

  it("prints a dedicated message when every workspace with the target script was skipped for its own reporter", async () => {
    const { stdout, code } = await runCli([], ALL_OWN_REPORTER_FIXTURE);

    assert.equal(code, 0);
    assert.match(stdout, /⊘ own-reporter-ws: skipped, own --test-reporter detected in its "test" script/);
    assert.match(stdout, /All workspaces with a "test" script were skipped \(own --test-reporter detected\)\./);
    assert.doesNotMatch(stdout, /No workspace has a "test" script\./);
    assert.doesNotMatch(stdout, /workspaces passed/);
  });

  it("--junit writes an aggregated JUnit report merging every workspace's testsuites", async () => {
    await withTempDir("sumlyzer-junit-cli-", async (outDir) => {
      const outFile = path.join(outDir, "report.xml");
      const { code } = await runCli(["--junit", outFile], JUNIT_FIXTURE);

      assert.equal(code, 1);

      const report = await readFile(outFile, "utf8");
      assert.match(report, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
      assert.match(report, /<testsuites>[\s\S]*<\/testsuites>/);
      assert.match(report, /<testsuite name="pass-ws">[\s\S]*<testcase name="adds numbers"/);
      assert.match(report, /<testsuite name="fail-ws">[\s\S]*<testcase name="breaks"/);
      assert.match(report, /<failure/);
      assertWellFormedXml(report);
    });
  });

  it("--junit keeps nested describe() blocks as nested <testsuite> elements without unbalancing the merged XML", async () => {
    await withTempDir("sumlyzer-junit-cli-", async (outDir) => {
      const outFile = path.join(outDir, "report.xml");
      await runCli(["--junit", outFile], JUNIT_FIXTURE);

      const report = await readFile(outFile, "utf8");
      assert.match(report, /<testsuite name="nested-ws › outer suite"[^>]*>[\s\S]*<testsuite name="inner suite"[^>]*>/);
      assertWellFormedXml(report);
    });
  });

  it("--junit writes to <dir>/junit.xml when <path> is an existing directory", async () => {
    await withTempDir("sumlyzer-junit-cli-", async (outDir) => {
      const { code } = await runCli(["--junit", outDir], JUNIT_FIXTURE);

      assert.equal(code, 1);

      const report = await readFile(path.join(outDir, "junit.xml"), "utf8");
      assert.match(report, /<testsuite name="pass-ws">/);
    });
  });

  it("prints a friendly message instead of a stack trace when the JUnit report can't be written", async () => {
    const reportPath = path.resolve("/no-such-directory/report.xml");
    const { stderr, code } = await runCli(["--junit", reportPath], JUNIT_FIXTURE);

    assert.equal(code, 1);
    assert.ok(stderr.includes(`Could not write JUnit report to "${reportPath}"`), stderr);
    assert.doesNotMatch(stderr, /at async|node:internal/);
  });
});

describe("sumlyzer node:test results", () => {
  /** Runs sumlyzer on a project whose only workspace, "ws", has this test script and these files. */
  async function runWorkspace({ script, files, args = [], env }) {
    return withTempDir("sumlyzer-results-", async (dir) => {
      await mkdir(path.join(dir, "ws"));
      await writeFile(path.join(dir, "package.json"), JSON.stringify({ workspaces: ["ws"] }));
      await writeFile(path.join(dir, "ws/package.json"), JSON.stringify({ name: "ws", scripts: { test: script } }));
      for (const [name, body] of Object.entries(files)) {
        await writeFile(path.join(dir, "ws", name), `import { describe, it } from "node:test";\n${body}\n`);
      }
      const result = await runCli(args, dir, env);
      const junit = await readFile(path.join(dir, "junit.xml"), "utf8").catch(() => null);

      return { ...result, junit };
    });
  }

  it("adds up the results of a script running node --test twice, JUnit included", async () => {
    const { stdout, junit } = await runWorkspace({
      script: "node --test a.mjs && node --test b.mjs",
      files: { "a.mjs": 'it("a1", () => {}); it("a2", () => {});', "b.mjs": 'it("b1", () => {});' },
      args: ["--junit", "junit.xml"]
    });

    assert.match(stdout, /│ 3 +│ 3 +│ 0 +│/);
    assert.match(junit, /a1[\s\S]*a2[\s\S]*b1/);
    assertWellFormedXml(junit);
  });

  it("lists a failure once, with what its file printed, and leaves out the todo tests", async () => {
    const { stdout, code } = await runWorkspace({
      script: "node --test a.mjs",
      files: {
        "a.mjs": `it("unfinished", { todo: true }, () => { throw new Error("todo error"); });
          describe("outer", () => describe("inner", () => it("broken", () => { console.log("debug log"); throw new Error("real error"); })));`
      }
    });

    assert.equal(code, 1);
    assert.match(stdout, /ℹ output of a\.mjs\ndebug log/);
    assert.match(stdout, /ws\n {4}✖ broken\n$/);
    assert.doesNotMatch(stdout, /✖ (unfinished|inner|outer)|todo error/);
  });

  it("reads the results of a test that writes to stdout without a final newline", async () => {
    const { stdout } = await runWorkspace({
      script: "node a.mjs",
      files: { "a.mjs": 'it("broken", () => { process.stdout.write("no newline"); throw new Error("real error"); });' }
    });

    assert.match(stdout, /✖ broken/);
    assert.match(stdout, /│ 1 +│ 0 +│ 1 +│/);
    assert.doesNotMatch(stdout, /"type"/);
  });
});

describe("sumlyzer --changed behavior", () => {
  it("also runs the workspaces that depend on a changed one, transitively", async () => {
    const { dir } = await gitFixture(CHANGED_DEPENDENTS_FIXTURE);
    await writeFile(path.join(dir, "workspaces/lib/index.mjs"), "export {};\n");

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /running 3\/4 workspace\(s\) with changes since "HEAD" \(incl\. dependents: app, e2e\)/);
    assert.match(stdout, /✓ lib/);
    assert.match(stdout, /✓ app/);
    assert.match(stdout, /✓ e2e/);
    assert.doesNotMatch(stdout, /other/);
  });

  it("doesn't run the dependencies of a changed workspace", async () => {
    const { dir } = await gitFixture(CHANGED_DEPENDENTS_FIXTURE);
    await writeFile(path.join(dir, "workspaces/app/index.mjs"), "export {};\n");

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /running 2\/4 workspace\(s\) with changes since "HEAD" \(incl\. dependents: e2e\)/);
    assert.doesNotMatch(stdout, /✓ lib/);
  });

  it("runs only the workspace with a changed file", async () => {
    const { dir } = await gitFixture();
    await writeFile(path.join(dir, "workspaces/app-a/NOTES.md"), "note\n");

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /running 1\/2 workspace\(s\) with changes/);
    assert.match(stdout, /✓ app-a/);
    assert.doesNotMatch(stdout, /app-b/);
  });

  it("ignores a changed file outside every workspace instead of running everything", async () => {
    const { dir } = await gitFixture();
    await writeFile(path.join(dir, "README.md"), "notes\n");

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /outside every workspace, ignoring/);
    assert.match(stdout, /No eligible workspace changed\./);
    assert.doesNotMatch(stdout, /✓ app-a/);
    assert.doesNotMatch(stdout, /✓ app-b/);
  });

  it("ignores a root-level file while still running the workspace that actually changed", async () => {
    const { dir } = await gitFixture();
    await writeFile(path.join(dir, "README.md"), "notes\n");
    await writeFile(path.join(dir, "workspaces/app-a/NOTES.md"), "note\n");

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /outside every workspace, ignoring/);
    assert.match(stdout, /✓ app-a/);
    assert.doesNotMatch(stdout, /app-b/);
  });

  it("--ref diffs against an explicit ref instead of auto-detecting", async () => {
    const { dir, baseline } = await gitFixture();
    await writeFile(path.join(dir, "workspaces/app-b/NOTES.md"), "note\n");
    await commitAll(dir, "touch app-b");

    const { stdout, code } = await runCli(["--changed", "--ref", baseline], dir);

    assert.equal(code, 0);
    assert.match(stdout, /✓ app-b/);
    assert.doesNotMatch(stdout, /app-a/);
    assert.doesNotMatch(stdout, /no --ref given/);
  });

  it("reports when nothing changed against the auto-detected ref", async () => {
    const { dir } = await gitFixture();
    await git(["branch", "origin/main"], dir);
    await git(["branch", "--set-upstream-to=origin/main"], dir);

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /No changes detected against "merge-base with "origin\/main""/);
  });

  it("fails and asks for --ref on a detached checkout, instead of passing without running anything", async () => {
    const { dir } = await gitFixture();
    await git(["checkout", "-q", "--detach"], dir);

    const { stderr, code } = await runCli(["--changed"], dir);

    assert.equal(code, 1);
    assert.match(stderr, /no upstream branch to compare against\. Pass a git ref, e\.g\. --ref origin\/main/);
  });

  it("auto-detects the merge-base with the upstream when the tree is clean and ahead", async () => {
    const { dir } = await gitFixture();
    await git(["branch", "origin/main"], dir);
    await git(["branch", "--set-upstream-to=origin/main"], dir);
    await writeFile(path.join(dir, "workspaces/app-b/NOTES.md"), "note\n");
    await commitAll(dir, "touch app-b");

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.ok(stdout.includes('comparing against "merge-base with "origin/main""'), stdout);
    assert.match(stdout, /✓ app-b/);
    assert.doesNotMatch(stdout, /app-a/);
  });

  it("finds the changed workspace when the project is in a subdirectory of the git repository", async () => {
    await withTempDir("sumlyzer-changed-subdir-", async (repo) => {
      const dir = path.join(repo, "project");
      await cp(CHANGED_FIXTURE, dir, { recursive: true });
      await git(["init", "-q"], repo);
      await commitAll(repo, "baseline");
      await appendFile(path.join(dir, "workspaces/app-a/test/index.spec.mjs"), "\n");

      const { stdout, code } = await runCli(["--changed"], dir);

      assert.equal(code, 0);
      assert.match(stdout, /✓ app-a/);
      assert.doesNotMatch(stdout, /app-b/);
    });
  });

  it("finds the workspace of a changed file whose name isn't ASCII", async () => {
    const { dir } = await gitFixture();
    await writeFile(path.join(dir, "workspaces/app-a/été.md"), "note\n");

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /✓ app-a/);
    assert.doesNotMatch(stdout, /outside every workspace/);
  });

  it("runs both workspaces when a file moves from one to the other", async () => {
    const { dir } = await gitFixture();
    await writeFile(path.join(dir, "workspaces/app-a/NOTES.md"), "a note long enough to be detected as a rename\n");
    await commitAll(dir, "add a note");
    await git(["mv", "workspaces/app-a/NOTES.md", "workspaces/app-b/NOTES.md"], dir);

    const { stdout, code } = await runCli(["--changed"], dir);

    assert.equal(code, 0);
    assert.match(stdout, /✓ app-a/);
    assert.match(stdout, /✓ app-b/);
  });

  it("rejects an empty --ref instead of auto-detecting one", async () => {
    const { dir } = await gitFixture();

    const { stdout, code } = await runCli(["--changed", "--ref", ""], dir);

    assert.equal(code, 1);
    assert.match(stdout, /--ref can't be empty/);
  });

  it("prints a friendly message instead of a stack trace when the cwd isn't a git repo", async () => {
    await withTempDir("sumlyzer-changed-no-git-", async (dir) => {
      await cp(CHANGED_FIXTURE, dir, { recursive: true });

      const { stderr, code } = await runCli(["--changed"], dir);

      assert.equal(code, 1);
      assert.match(stderr, /could not compute changed files against "auto-detected"/);
      assert.doesNotMatch(stderr, /at async|node:internal/);
    });
  });

  it("rejects --ref without --changed", async () => {
    const { dir } = await gitFixture();

    const { stdout, code } = await runCli(["--ref", "HEAD"], dir);

    assert.equal(code, 1);
    assert.match(stdout, /--ref only applies with --changed/);
  });

  it("warns that no JUnit report is written when --changed leaves nothing to run", async () => {
    const { dir } = await gitFixture();
    const junitPath = path.join(dir, "junit.xml");

    const { stdout, code } = await runCli(["--changed", "--ref", "HEAD", "--junit", junitPath], dir);

    assert.equal(code, 0);
    assert.ok(stdout.includes(`--junit: no report written to "${junitPath}" (no workspace ran)`), stdout);
    await assert.rejects(readFile(junitPath));
  });
});

