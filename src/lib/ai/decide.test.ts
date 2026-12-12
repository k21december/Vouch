import { test } from "node:test";
import assert from "node:assert/strict";
import { decideAi, startOfUtcDay } from "./decide.ts";

test("cached explanation is returned even when over the cap", () => {
    assert.deepEqual(decideAi("They both work in payments.", 999), { kind: "cached", text: "They both work in payments." });
});

test("no cache and cap reached → capped (caller returns the fallback)", () => {
    assert.deepEqual(decideAi(null, 30), { kind: "capped" });
    assert.deepEqual(decideAi("   ", 31), { kind: "capped" });
    assert.deepEqual(decideAi(undefined, 5, 5), { kind: "capped" });
});

test("no cache and under the cap → generate", () => {
    assert.deepEqual(decideAi(null, 0), { kind: "generate" });
    assert.deepEqual(decideAi("", 29), { kind: "generate" });
});

test("startOfUtcDay truncates to midnight UTC", () => {
    assert.equal(startOfUtcDay(new Date("2026-12-12T23:59:59.999Z")), "2026-12-12T00:00:00.000Z");
});
