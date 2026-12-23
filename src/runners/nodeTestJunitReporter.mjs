import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { junit } from "node:test/reporters";

import { JUNIT_DIR_ENV } from "./nodeTestEvents.mjs";

/**
 * node:test's own JUnit reporter, writing one file per process: a script running
 * `node --test` twice would otherwise overwrite its first report.
 * @param {Parameters<typeof junit>[0]} source
 * @returns {AsyncGenerator<string>}
 */
// eslint-disable-next-line require-yield -- a reporter has to be a generator, even with nothing for its destination.
export default async function* nodeTestJunitReporter(source) {
  const dir = /** @type {string} */ (process.env[JUNIT_DIR_ENV]);
  const file = path.join(dir, `${Date.now()}-${process.pid}.xml`);

  mkdirSync(dir, { recursive: true });
  for await (const chunk of junit(source)) {
    appendFileSync(file, chunk);
  }
}
