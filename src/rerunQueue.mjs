import { setTimeout as delay } from "node:timers/promises";

// Nothing tells whether the user or the running script wrote a file. Without this
// limit, a script writing a new file on every run would re-run itself forever.
const MAX_CONSECUTIVE_SELF_RERUNS = 2;

/**
 * Runs one batch of changes at a time: changes made during a run go to the next one.
 *
 * Except for the files the workspace's own script generates: those that change during
 * the first run, or that still change after MAX_CONSECUTIVE_SELF_RERUNS. An edit made
 * while the workspace isn't running makes a file a source again.
 */
export class RerunQueue {
  #signal;
  #debounceMs;
  #settleMs;
  #isFirstRun = true;
  #runEndedAt = Infinity;
  /** @type {Set<string>} */
  #running = new Set();
  /** @type {Map<string, { isSelfChange: boolean }>} */
  #pending = new Map();
  /** @type {Map<string, number>} */
  #selfReruns = new Map();
  /** @type {Set<string>} */
  #generated = new Set();
  /** @type {string[]} */
  #newlyGenerated = [];
  #wake = () => {};

  /** @param {{ signal: AbortSignal, debounceMs?: number, settleMs?: number }} options */
  constructor({ signal, debounceMs = 300, settleMs = 500 }) {
    this.#signal = signal;
    this.#debounceMs = debounceMs;
    this.#settleMs = settleMs;
    signal.addEventListener("abort", () => this.#wake(), { once: true });
  }

  /**
   * @param {string} wsPath
   * @param {string} file
   * @param {number} modifiedAt ms since the epoch
   */
  add(wsPath, file, modifiedAt) {
    if (!this.#running.has(wsPath) || modifiedAt > this.#runEndedAt) {
      this.#generated.delete(file);
      this.#pending.set(wsPath, { isSelfChange: false });
      this.#wake();
      return;
    }

    if (this.#generated.has(file)) {
      return;
    }
    if (this.#isFirstRun) {
      this.#generated.add(file);
    }
    else if ((this.#selfReruns.get(wsPath) ?? 0) >= MAX_CONSECUTIVE_SELF_RERUNS) {
      this.#generated.add(file);
      this.#newlyGenerated.push(file);
    }
    else {
      this.#pending.set(wsPath, { isSelfChange: true });
    }
  }

  /**
   * Resolves once the signal aborts, except during the first run, whose rejection goes through.
   * @param {object} params
   * @param {Iterable<string>} params.wsPaths
   * @param {() => Promise<void>} params.firstRun
   * @param {(changedPaths: Set<string>) => Set<string>} params.selectAffected
   * @param {(changedPaths: Set<string>, affectedPaths: Set<string>) => Promise<void>} params.rerun
   * @param {(files: string[]) => void} params.onGenerated
   */
  async process({ wsPaths, firstRun, selectAffected, rerun, onGenerated }) {
    await this.#track(wsPaths, firstRun);
    this.#isFirstRun = false;

    while (await this.#hasBatch()) {
      const changed = this.#takeBatch();
      const affected = selectAffected(changed);
      if (affected.size === 0) {
        continue;
      }

      try {
        await this.#track(affected, () => rerun(changed, affected));
      }
      catch (error) {
        if (!this.#signal.aborted) {
          throw error;
        }
      }
      if (this.#newlyGenerated.length > 0) {
        onGenerated(this.#newlyGenerated.splice(0));
      }
    }
  }

  /**
   * @param {Iterable<string>} wsPaths
   * @param {() => Promise<void>} run
   */
  async #track(wsPaths, run) {
    this.#running = new Set(wsPaths);
    this.#runEndedAt = Infinity;
    await run();
    // The last writes of a script are notified just after it exits.
    this.#runEndedAt = Date.now();
    await this.#delay(this.#settleMs);
    this.#running.clear();
  }

  async #hasBatch() {
    if (this.#pending.size === 0 && !this.#signal.aborted) {
      /** @type {PromiseWithResolvers<void>} */
      const { promise, resolve } = Promise.withResolvers();
      this.#wake = resolve;
      await promise;
    }
    await this.#delay(this.#debounceMs);

    return !this.#signal.aborted;
  }

  #takeBatch() {
    for (const [wsPath, { isSelfChange }] of this.#pending) {
      this.#selfReruns.set(wsPath, isSelfChange ? (this.#selfReruns.get(wsPath) ?? 0) + 1 : 0);
    }
    const changed = new Set(this.#pending.keys());
    this.#pending.clear();

    return changed;
  }

  /** @param {number} ms */
  async #delay(ms) {
    // Rejects only when the signal aborts, which the callers check.
    await delay(ms, undefined, { signal: this.#signal }).catch(() => {});
  }
}
