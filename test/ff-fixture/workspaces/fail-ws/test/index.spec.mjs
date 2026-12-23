import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

test("first failure", () => {
  console.log("printed before failing");
  throw new Error("boom");
});

test("slow", () => delay(Number(process.env.SLOW_TEST_MS)));

test("second failure", () => {
  throw new Error("too late");
});
