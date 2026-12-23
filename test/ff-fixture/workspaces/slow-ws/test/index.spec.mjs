import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

test("slow", () => delay(Number(process.env.SLOW_TEST_MS)));
