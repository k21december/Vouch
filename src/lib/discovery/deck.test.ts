import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeck, type CandidateFields, type PoolEntry, type ReferrerFields } from "./deck.ts";

const VIEWER = "00000000-0000-0000-0000-000000000000";

function cand(id: string, o: Partial<CandidateFields> = {}): CandidateFields {
    return {
        user_id: id, seniority: "senior", skills: ["React"], domains: ["Fintech"],
        intent_role: "SWE", intent_role_custom: null, impact_score: 50, ...o,
    };
}
function ref(id: string, o: Partial<ReferrerFields> = {}): ReferrerFields {
    return {
        user_id: id, company: "Acme", job_title: "EM", seniority: "senior",
        refer_roles: ["SWE"], prefer_skills: ["React"], prefer_domains: ["Fintech"], ...o,
    };
}
function referrerEntry(id: string, o: Partial<ReferrerFields> = {}, settings: PoolEntry["profile"]["settings"] = {}): PoolEntry {
    return {
        profile: { id, role: "referrer", full_name: `R ${id}`, first_name: null, last_name: null, headline: null, company: null, settings },
        referrer: ref(id, o),
        jobs: [{ title: "Backend Engineer", company: "Acme" }],
    };
}
function candidateEntry(id: string, o: Partial<CandidateFields> = {}): PoolEntry {
    return {
        profile: { id, role: "candidate", full_name: `C ${id}`, first_name: null, last_name: null, headline: null, company: null, settings: {} },
        candidate: cand(id, o),
    };
}

const viewer = cand(VIEWER);

describe("buildDeck", () => {
    it("excludes swiped, self, same-role, hidden and non-onboarded profiles", () => {
        const pool: PoolEntry[] = [
            referrerEntry("a"),
            referrerEntry("swiped"),
            referrerEntry("hidden", {}, { profile_visible: false }),
            candidateEntry("same-role"),
            referrerEntry(VIEWER),
            { profile: referrerEntry("no-row").profile, referrer: null },
        ];
        const ids = buildDeck("candidate", viewer, pool, ["swiped"]).map((c) => c.id);
        assert.deepEqual(ids, ["a"]);
    });

    it("keeps profiles whose settings explicitly allow visibility", () => {
        const ids = buildDeck("candidate", viewer, [referrerEntry("v", {}, { profile_visible: true })], []).map((c) => c.id);
        assert.deepEqual(ids, ["v"]);
    });

    it("orders by score desc, ties by id", () => {
        const pool = [
            referrerEntry("low", { prefer_skills: ["Cobol"], prefer_domains: ["Mining"], refer_roles: ["PM"] }),
            referrerEntry("tie-b"),
            referrerEntry("tie-a"),
        ];
        const deck = buildDeck("candidate", viewer, pool, []);
        assert.deepEqual(deck.map((c) => c.id), ["tie-a", "tie-b", "low"]);
        assert.ok(deck[0].score > deck[2].score);
        assert.equal(deck[0].score, deck[1].score);
    });

    it("scores candidate-first for a referrer viewer and shows candidate fields", () => {
        const deck = buildDeck("referrer", ref(VIEWER), [candidateEntry("c1"), referrerEntry("r1")], []);
        assert.equal(deck.length, 1);
        assert.equal(deck[0].role, "candidate");
        assert.equal(deck[0].title, "SWE");
        assert.deepEqual(deck[0].tags, ["React", "Fintech"]);
        assert.ok(deck[0].score > 0.9);
    });

    it("puts the referrer's jobs on referrer cards", () => {
        const [card] = buildDeck("candidate", viewer, [referrerEntry("a")], []);
        assert.deepEqual(card.jobs, [{ title: "Backend Engineer", company: "Acme" }]);
    });

    it("respects the limit", () => {
        const pool = Array.from({ length: 30 }, (_, i) => referrerEntry(`r${String(i).padStart(2, "0")}`));
        assert.equal(buildDeck("candidate", viewer, pool, []).length, 20);
        assert.equal(buildDeck("candidate", viewer, pool, [], 5).length, 5);
    });

    it("never puts email or phone on a card", () => {
        // Even if a row smuggles PII in, the card is built field by field.
        const leaky = referrerEntry("a");
        Object.assign(leaky.profile, { email: "x@example.com", phone: "555" });
        const deck = [
            ...buildDeck("candidate", viewer, [leaky], []),
            ...buildDeck("referrer", ref(VIEWER), [candidateEntry("c")], []),
        ];
        assert.equal(deck.length, 2);
        for (const card of deck) {
            assert.ok(!("email" in card) && !("phone" in card));
            assert.ok(!JSON.stringify(card).includes("x@example.com"));
        }
    });
});
