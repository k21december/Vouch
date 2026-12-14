import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CANDIDATE_COUNT, REFERRER_COUNT, seedDemoData } from "./seed.ts";

type Row = Record<string, unknown>;

/**
 * In-memory stand-in for the service-role client: GoTrue admin users plus
 * upsert-by-key tables. It counts real inserts, so a second seed run can be
 * shown to insert nothing.
 */
function fakeAdmin() {
    const users: { id: string; email: string }[] = [];
    const tables = new Map<string, Map<string, Row>>();
    const inserted = new Map<string, number>();
    let createUserCalls = 0;

    const client = {
        auth: {
            admin: {
                async listUsers({ page, perPage }: { page: number; perPage: number }) {
                    return { data: { users: users.slice((page - 1) * perPage, page * perPage) }, error: null };
                },
                async createUser({ email }: { email: string }) {
                    createUserCalls++;
                    if (users.some((u) => u.email === email)) return { data: { user: null }, error: { message: "already registered" } };
                    const user = { id: crypto.randomUUID(), email };
                    users.push(user);
                    return { data: { user }, error: null };
                },
            },
        },
        from(table: string) {
            return {
                async upsert(rows: Row[], { onConflict }: { onConflict: string }) {
                    const t = tables.get(table) ?? new Map<string, Row>();
                    tables.set(table, t);
                    for (const row of rows) {
                        const key = String(row[onConflict]);
                        if (!t.has(key)) inserted.set(table, (inserted.get(table) ?? 0) + 1);
                        t.set(key, { ...t.get(key), ...row });
                    }
                    return { error: null };
                },
            };
        },
    };
    return { client: client as never, users, tables, inserted, calls: () => createUserCalls };
}

describe("seedDemoData", () => {
    it("refuses a short password before touching anything", async () => {
        const fake = fakeAdmin();
        const r = await seedDemoData(fake.client, "short");
        assert.equal(r.ok, false);
        assert.equal(fake.calls(), 0);
    });

    it("creates finished-onboarding users once, and a second run inserts nothing", async () => {
        const fake = fakeAdmin();
        const total = REFERRER_COUNT + CANDIDATE_COUNT;

        const first = await seedDemoData(fake.client, "demo-password");
        assert.deepEqual(first, { ok: true, usersCreated: total, usersExisting: 0, referrers: REFERRER_COUNT, candidates: CANDIDATE_COUNT });

        // Every profile has a role, finished onboarding and a matching role row.
        const profiles = [...fake.tables.get("profiles")!.values()];
        assert.equal(profiles.length, total);
        for (const p of profiles) {
            assert.equal(p.previous_state, "onboarding_completed");
            const roleTable = p.role === "candidate" ? "candidate_profiles" : "referrer_profiles";
            assert.ok(fake.tables.get(roleTable)!.has(String(p.id)), `no ${roleTable} row for ${p.email}`);
        }

        const insertedAfterFirst = new Map(fake.inserted);
        const callsAfterFirst = fake.calls();
        const snapshot = JSON.stringify([...fake.tables.entries()].map(([k, v]) => [k, [...v.entries()]]));

        const second = await seedDemoData(fake.client, "demo-password");
        assert.deepEqual(second, { ok: true, usersCreated: 0, usersExisting: total, referrers: REFERRER_COUNT, candidates: CANDIDATE_COUNT });
        assert.equal(fake.calls(), callsAfterFirst, "second run called createUser");
        assert.equal(fake.users.length, total);
        assert.deepEqual(fake.inserted, insertedAfterFirst, "second run inserted rows");
        assert.equal(JSON.stringify([...fake.tables.entries()].map(([k, v]) => [k, [...v.entries()]])), snapshot, "second run changed data");
        assert.ok(!fake.tables.has("swipes") && !fake.tables.has("matches"), "seed wrote swipes or matches");
    });

    it("finishes a partial seed instead of skipping it", async () => {
        const fake = fakeAdmin();
        fake.users.push({ id: crypto.randomUUID(), email: "referrer_0@vouch-demo.test" });
        const r = await seedDemoData(fake.client, "demo-password");
        assert.ok(r.ok && r.usersExisting === 1 && r.usersCreated === REFERRER_COUNT + CANDIDATE_COUNT - 1);
    });
});
