import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CANDIDATE_COUNT, REFERRER_COUNT, seedDemoData } from "./seed.ts";

/**
 * GoTrue answers 504 after its max_request_duration. The user may or may not have been
 * written, so each failing createUser here either commits the user (then 504s) or not.
 */
function flakyAdmin(failures: ("committed" | "lost" | "bad-request")[]) {
    const users: { id: string; email: string }[] = [];
    let calls = 0;
    const client = {
        auth: {
            admin: {
                async listUsers() {
                    return { data: { users }, error: null };
                },
                async createUser({ email }: { email: string }) {
                    calls++;
                    const f = failures.shift();
                    if (f === "bad-request") return { data: { user: null }, error: { name: "AuthApiError", status: 400, message: "bad" } };
                    if (users.some((u) => u.email === email)) return { data: { user: null }, error: { name: "AuthApiError", status: 422, message: "already registered" } };
                    if (f === "committed") users.push({ id: crypto.randomUUID(), email });
                    if (f) return { data: { user: null }, error: { name: "AuthRetryableFetchError", status: 504, message: "{}" } };
                    const user = { id: crypto.randomUUID(), email };
                    users.push(user);
                    return { data: { user }, error: null };
                },
            },
        },
        from: () => ({ upsert: async () => ({ error: null }) }),
    };
    return { client: client as never, users, calls: () => calls };
}

describe("seedDemoData on GoTrue timeouts", () => {
    const total = REFERRER_COUNT + CANDIDATE_COUNT;

    it("retries a 504 and does not double-create a user the timed-out call committed", async () => {
        const fake = flakyAdmin(["lost", "committed"]);
        const r = await seedDemoData(fake.client, "demo-password");
        assert.equal(r.ok, true, JSON.stringify(r));
        assert.equal(fake.users.length, total);
        assert.equal(new Set(fake.users.map((u) => u.email)).size, total);
        // "lost" costs one extra call; "committed" is found by the re-read, not created again.
        assert.equal(fake.calls(), total + 1);
    });

    it("gives up after three 504s with the status in the error", async () => {
        const fake = flakyAdmin(["lost", "lost", "lost"]);
        const r = await seedDemoData(fake.client, "demo-password");
        assert.deepEqual(r, { ok: false, error: "Could not create referrer_0@vouch-demo.test: status 504 {}" });
    });

    it("does not retry a non-retryable error", async () => {
        const fake = flakyAdmin(["bad-request"]);
        const r = await seedDemoData(fake.client, "demo-password");
        assert.equal(r.ok, false);
        assert.equal(fake.calls(), 1);
    });
});
