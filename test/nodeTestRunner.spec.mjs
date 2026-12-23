import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { hasOwnReporter, parseResult, prepareEnv } from "../src/runners/nodeTest.mjs";
import { withTempDir } from "./gitTestHelpers.mjs";

const execFileAsync = promisify(execFile);

const REPORTER_URL = new URL("../src/runners/nodeTestReporter.mjs", import.meta.url).href;
const JUNIT_REPORTER_URL = new URL("../src/runners/nodeTestJunitReporter.mjs", import.meta.url).href;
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

  it("also registers the junit reporter, with its directory, when one is given", () => {
    const env = prepareEnv({}, { junitDir: "/tmp/my project/junit" });

    assert.equal(env.NODE_OPTIONS, `${TEST_REPORTER_FLAGS} --test-reporter="${JUNIT_REPORTER_URL}" --test-reporter-destination=stdout`);
    assert.equal(env.SUMLYZER_JUNIT_DIR, "/tmp/my project/junit");
  });

  it("writes one junit report per process, whatever the characters in the directory", async () => {
    await withTempDir("sumlyzer-junit-", async (dir) => {
      const junitDir = path.join(dir, String.raw`out\with\backslashes and spaces`);
      await writeFile(path.join(dir, "ok.spec.mjs"), "import { test } from 'node:test'; test('ok', () => {});");

      const env = prepareEnv({ ...process.env }, { junitDir });
      await execFileAsync(process.execPath, ["--test", "ok.spec.mjs"], { cwd: dir, env });
      await execFileAsync(process.execPath, ["--test", "ok.spec.mjs"], { cwd: dir, env });

      assert.equal((await readdir(junitDir)).length, 2);
    });
  });

  it("strips NODE_TEST_CONTEXT so a nested node:test workspace never sees itself as a child run", () => {
    const env = prepareEnv({ PATH: "/usr/bin", NODE_TEST_CONTEXT: "child-v8" });

    assert.equal(env.NODE_TEST_CONTEXT, undefined);
    assert.equal(env.PATH, "/usr/bin");
  });
});

describe("prepareEnv with failFast", () => {
  it("tells the reporter, without leaking it to a sumlyzer started by a script", () => {
    const env = prepareEnv({}, { failFast: true });

    assert.equal(env.SUMLYZER_FAIL_FAST, "1");
    assert.equal(prepareEnv(env).SUMLYZER_FAIL_FAST, undefined);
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
