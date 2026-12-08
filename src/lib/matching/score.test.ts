import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeScore } from "./score.ts";
import { deriveMatchStatus } from "./matchStatus.ts";
import type { Database } from "../supabase/database.types.ts";

type Candidate = Database["public"]["Tables"]["candidate_profiles"]["Row"];
type Referrer = Database["public"]["Tables"]["referrer_profiles"]["Row"];

function candidate(overrides: Partial<Candidate> = {}): Candidate {
    return {
        user_id: "candidate",
        seniority: "senior",
        skills: ["React", "Node"],
        domains: ["Fintech"],
        intent_role: "SWE",
        intent_role_custom: null,
        impact_score: 80,
        years_working: 6,
        portfolio_url: null,
        portfolio_path: null,
        portfolio_filename: null,
        portfolio_uploaded_at: null,
        updated_at: "2026-01-01T00:00:00.000Z",
        ...overrides,
    };
}

function referrer(overrides: Partial<Referrer> = {}): Referrer {
    return {
        user_id: "referrer",
        company: "Example",
        job_title: "Engineering Manager",
        seniority: "senior",
        refer_roles: ["SWE"],
        prefer_skills: ["React", "Node"],
        prefer_domains: ["Fintech"],
        updated_at: "2026-01-01T00:00:00.000Z",
        ...overrides,
    };
}

describe("computeScore", () => {
    it("scores a close role, skill, and domain match highly", () => {
        const result = computeScore(candidate(), referrer());
        assert.ok(result.totalScore > 0.9);
        assert.equal(result.breakdown.roleAlignment, 1);
        assert.equal(result.breakdown.intentFit, 1);
        assert.ok(result.breakdown.riskReduction > 0.9);
    });

    it("scores a mismatched candidate lower", () => {
        const aligned = computeScore(candidate(), referrer());
        const mismatched = computeScore(
            candidate({
                seniority: "junior",
                skills: ["Design"],
                domains: ["Consumer"],
                intent_role: "Finance",
                impact_score: 10,
            }),
            referrer({ seniority: "principal" })
        );
        assert.ok(mismatched.totalScore < aligned.totalScore);
        assert.equal(mismatched.breakdown.intentFit, 0);
    });

    it("matches roles and skills without caring about case", () => {
        const result = computeScore(
            candidate({ intent_role: "swe", skills: ["react"] }),
            referrer({ refer_roles: ["SWE"], prefer_skills: ["React"] })
        );
        assert.equal(result.breakdown.intentFit, 1);
        assert.ok(result.breakdown.roleAlignment > 0.5);
    });

    it("keeps every component and the total inside 0..1", () => {
        const samples = [
            computeScore(candidate(), referrer()),
            computeScore(candidate({ skills: [], domains: [], impact_score: 0 }), referrer()),
            computeScore(
                candidate({ seniority: "junior", impact_score: 200 }),
                referrer({ seniority: "principal", prefer_skills: [], prefer_domains: [] })
            ),
        ];
        for (const sample of samples) {
            for (const value of [sample.totalScore, ...Object.values(sample.breakdown)]) {
                assert.ok(value >= 0 && value <= 1);
            }
        }
    });
});

describe("deriveMatchStatus", () => {
    it("accepts only when both sides accept", () => {
        assert.equal(deriveMatchStatus("accepted", "accepted"), "accepted");
        assert.equal(deriveMatchStatus("accepted", "pending"), "pending");
        assert.equal(deriveMatchStatus("pending", "accepted"), "pending");
        assert.equal(deriveMatchStatus("pending", "pending"), "pending");
    });

    it("declines when either side declines", () => {
        assert.equal(deriveMatchStatus("declined", "accepted"), "declined");
        assert.equal(deriveMatchStatus("accepted", "declined"), "declined");
        assert.equal(deriveMatchStatus("declined", "pending"), "declined");
    });
});
