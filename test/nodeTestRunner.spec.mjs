import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { hasOwnReporter, parseResult, prepareEnv } from "../src/runners/nodeTest.mjs";
import { withTempDir } from "./gitTestHelpers.mjs";

const execFileAsync = promisify(execFile);

const REPORTER_URL = new URL("../src/runners/nodeTestReporter.mjs", import.meta.url).href;
const TEST_REPORTER_FLAGS = `--test-reporter="${REPORTER_URL}" --test-reporter-destination=stdout`;

describe("prepareEnv", () => {
  it("forces sumlyzer's own test reporter regardless of the child's TTY detection", () => {
    const env = prepareEnv({ PATH: "/usr/bin" });

    assert.equal(env.PATH, "/usr/bin");
    assert.equal(env.NODE_OPTIONS, TEST_REPORTER_FLAGS);
  });

  it("appends to an existing NODE_OPTIONS instead of overwriting it", () => {
    const env = prepareEnv({ NODE_OPTIONS: "--max-old-space-size=4096" });

    assert.equal(env.NODE_OPTIONS, `--max-old-space-size=4096 ${TEST_REPORTER_FLAGS}`);
  });

  it("also registers a junit reporter when a destination path is given", () => {
    const env = prepareEnv({}, "/tmp/report.xml");

    assert.equal(
      env.NODE_OPTIONS,
      `${TEST_REPORTER_FLAGS} --test-reporter=junit --test-reporter-destination="/tmp/report.xml"`
    );
  });

  it("quotes a junit destination path containing spaces so NODE_OPTIONS doesn't split it", () => {
    const env = prepareEnv({}, "/tmp/my project/report.xml");

    assert.equal(
      env.NODE_OPTIONS,
      `${TEST_REPORTER_FLAGS} --test-reporter=junit --test-reporter-destination="/tmp/my project/report.xml"`
    );
  });

  it("escapes backslashes and quotes in the junit path", () => {
    const env = prepareEnv({}, String.raw`C:\Temp\say "hi"\report.xml`);

    assert.ok(
      env.NODE_OPTIONS.endsWith(String.raw` --test-reporter-destination="C:\\Temp\\say \"hi\"\\report.xml"`),
      env.NODE_OPTIONS
    );
  });

  it("writes the junit report to the exact path, backslashes included", async () => {
    await withTempDir("sumlyzer-node-options-", async (dir) => {
      // Nested directories on Windows, one directory name on POSIX.
      const junitDir = path.join(dir, String.raw`out\with\backslashes`);
      await mkdir(junitDir, { recursive: true });
      await writeFile(path.join(dir, "ok.spec.mjs"), "import { test } from 'node:test'; test('ok', () => {});");
      const junitPath = path.join(junitDir, "report.xml");

      const env = prepareEnv({ ...process.env }, junitPath);
      await execFileAsync(process.execPath, ["--test", "ok.spec.mjs"], { cwd: dir, env });

      await assert.doesNotReject(access(junitPath));
    });
  });

  it("strips NODE_TEST_CONTEXT so a nested node:test workspace never sees itself as a child run", () => {
    const env = prepareEnv({ PATH: "/usr/bin", NODE_TEST_CONTEXT: "child-v8" });

    assert.equal(env.NODE_TEST_CONTEXT, undefined);
    assert.equal(env.PATH, "/usr/bin");
  });
});

describe("hasOwnReporter", () => {
  it("flags a workspace script that configures its own --test-reporter", () => {
    assert.equal(hasOwnReporter('node --test --test-reporter=spec --test-reporter-destination=stdout "./test/*.spec.mjs"'), true);
    assert.equal(hasOwnReporter("node --test --test-reporter tap"), true);
  });

  it("does not flag --test-reporter-destination on its own (no --test-reporter alongside it)", () => {
    assert.equal(hasOwnReporter("node --test --test-reporter-destination=stdout"), false);
  });

  it("does not flag a plain node --test invocation", () => {
    assert.equal(hasOwnReporter('node --test "./test/*.spec.mjs"'), false);
  });
});

describe("parseResult", () => {
  it("parses the reporter's events out of stdout", () => {
    const stdout = `${JSON.stringify({ type: "test:fail", name: "boom", durationMs: 1, error: null })}\n`;

    const { counts, failures } = parseResult({ stdout, stderr: "" });

    assert.equal(counts, null);
    assert.deepEqual(failures, [{ name: "boom", durationMs: 1, error: null }]);
  });

  it("keeps the raw output without npm's warn lines, for workspaces the runner can't parse", () => {
    const { output } = parseResult({ stdout: 'npm warn Unknown env config "allow-git".\nnot ok 1\n', stderr: "Error: boom\n" });

    assert.equal(output, "not ok 1\nError: boom");
  });
});
