import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formFields, parse } from "./common.ts";
import { SendMessageSchema } from "./chat.ts";
import { SwipeSchema } from "./discovery.ts";
import { JobSchema } from "./job.ts";
import { CandidateIdSchema, MatchIdSchema } from "./match.ts";
import { CandidateProfileSchema, OnboardingSchema, PortfolioFileSchema, ReferrerProfileSchema } from "./profile.ts";

const ID = "3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
const SCRIPT = `<script>alert("x")</script>`;

/** Expect a refusal whose message mentions `hint`. Messages are shown to users, so they must be readable. */
function rejects(schema: Parameters<typeof parse>[0], input: unknown, hint: RegExp) {
    const r = parse(schema, input);
    assert.equal(r.ok, false, `accepted ${JSON.stringify(input)}`);
    if (!r.ok) assert.match(r.error, hint);
}

function accepts<T>(schema: Parameters<typeof parse>[0], input: unknown): T {
    const r = parse(schema, input);
    assert.ok(r.ok, r.ok ? "" : r.error);
    return r.data as T;
}

describe("SendMessageSchema", () => {
    it("trims and accepts 1..2000 characters", () => {
        assert.deepEqual(accepts(SendMessageSchema, { matchId: ID, body: "  hi  " }), { matchId: ID, body: "hi" });
        accepts(SendMessageSchema, { matchId: ID, body: "a".repeat(2000) });
    });
    it("rejects empty, blank, too long, wrong type and a bad match id", () => {
        rejects(SendMessageSchema, { matchId: ID, body: "" }, /empty/);
        rejects(SendMessageSchema, { matchId: ID, body: "   \n " }, /empty/);
        rejects(SendMessageSchema, { matchId: ID, body: "a".repeat(2001) }, /2000/);
        rejects(SendMessageSchema, { matchId: ID, body: 42 }, /text/);
        rejects(SendMessageSchema, { matchId: "1; drop table", body: "hi" }, /Invalid match/);
        rejects(SendMessageSchema, { body: "hi" }, /Invalid match/);
    });
    it("keeps script-like text as plain text", () => {
        assert.equal(accepts<{ body: string }>(SendMessageSchema, { matchId: ID, body: SCRIPT }).body, SCRIPT);
    });
});

describe("SwipeSchema", () => {
    it("accepts a uuid and a boolean", () => {
        accepts(SwipeSchema, { targetId: ID, liked: false });
    });
    it("rejects a non-uuid, a string boolean and a missing field", () => {
        rejects(SwipeSchema, { targetId: "abc", liked: true }, /Invalid profile/);
        rejects(SwipeSchema, { targetId: ID, liked: "true" }, /like or pass/);
        rejects(SwipeSchema, { targetId: ID }, /like or pass/);
    });
});

describe("MatchIdSchema / CandidateIdSchema", () => {
    it("accepts uuids; candidate id is optional", () => {
        accepts(MatchIdSchema, ID);
        accepts(CandidateIdSchema, undefined);
    });
    it("rejects non-uuids and non-strings", () => {
        rejects(MatchIdSchema, "not-a-uuid", /Invalid match/);
        rejects(MatchIdSchema, 7, /Invalid match/);
        rejects(CandidateIdSchema, "../etc/passwd", /Invalid candidate/);
    });
});

describe("OnboardingSchema", () => {
    it("accepts a complete form and normalises the phone", () => {
        const d = accepts<{ phone: string }>(OnboardingSchema, { role: "candidate", fullName: "Ada Lovelace", portfolio: "", phone: "+1 (555) 010-0000" });
        assert.equal(d.phone, "15550100000");
    });
    it("rejects bad role, short name, long name, bad URL and short phone", () => {
        rejects(OnboardingSchema, { role: "admin", fullName: "Ada" }, /candidate or referrer/);
        rejects(OnboardingSchema, { role: "candidate", fullName: "A" }, /at least 2/);
        rejects(OnboardingSchema, { role: "candidate", fullName: "A".repeat(101) }, /at most 100/);
        rejects(OnboardingSchema, { role: "candidate", fullName: "Ada", portfolio: "javascript:alert(1)" }, /http/);
        rejects(OnboardingSchema, { role: "candidate", fullName: "Ada", phone: "123" }, /7 to 15/);
        rejects(OnboardingSchema, { role: "candidate" }, /Name is required/);
    });
    it("keeps a script-like name as plain text", () => {
        assert.equal(accepts<{ fullName: string }>(OnboardingSchema, { role: "referrer", fullName: SCRIPT }).fullName, SCRIPT);
    });
});

describe("CandidateProfileSchema", () => {
    const ok = { yearsWorking: "3", skills: "SQL, Go, SQL", domains: "", intentRole: "SWE" };
    it("coerces years and dedupes lists", () => {
        const d = accepts<{ yearsWorking: number; skills: string[] }>(CandidateProfileSchema, ok);
        assert.equal(d.yearsWorking, 3);
        assert.deepEqual(d.skills, ["SQL", "Go"]);
    });
    it("rejects bad years, too many skills, a long skill and Other without a role", () => {
        rejects(CandidateProfileSchema, { ...ok, yearsWorking: "abc" }, /number/);
        rejects(CandidateProfileSchema, { ...ok, yearsWorking: "41" }, /40/);
        rejects(CandidateProfileSchema, { ...ok, skills: Array.from({ length: 26 }, (_, i) => `s${i}`).join(",") }, /25/);
        rejects(CandidateProfileSchema, { ...ok, skills: "x".repeat(61) }, /60/);
        rejects(CandidateProfileSchema, { ...ok, intentRole: "Other", intentRoleCustom: "" }, /specify/);
        rejects(CandidateProfileSchema, { ...ok, intentRole: undefined }, /Role is required/);
    });
});

describe("ReferrerProfileSchema", () => {
    const ok = { company: "Acme", jobTitle: "Staff Engineer", seniority: "staff", referRoles: "SWE", preferSkills: "", preferDomains: "" };
    it("accepts a valid profile", () => {
        accepts(ReferrerProfileSchema, ok);
    });
    it("rejects a missing company, unknown seniority and a wrong type", () => {
        rejects(ReferrerProfileSchema, { ...ok, company: "  " }, /Company is required/);
        rejects(ReferrerProfileSchema, { ...ok, seniority: "ceo" }, /seniority/);
        rejects(ReferrerProfileSchema, { ...ok, referRoles: ["SWE"] }, /text/);
    });
});

describe("JobSchema", () => {
    const ok = { company: "Acme", title: "Backend Engineer", description: "Build APIs", requirements: "Go, SQL" };
    it("accepts a job and fills optional fields", () => {
        const d = accepts<{ location: string; jobUrl: string }>(JobSchema, ok);
        assert.equal(d.location, "");
        assert.equal(d.jobUrl, "");
    });
    it("rejects missing title, huge description and a non-http URL", () => {
        rejects(JobSchema, { ...ok, title: undefined }, /Job title is required/);
        rejects(JobSchema, { ...ok, description: "x".repeat(5001) }, /5000/);
        rejects(JobSchema, { ...ok, jobUrl: "ftp://example.com" }, /http/);
    });
    it("keeps script-like description as plain text", () => {
        assert.equal(accepts<{ description: string }>(JobSchema, { ...ok, description: SCRIPT }).description, SCRIPT);
    });
});

describe("PortfolioFileSchema", () => {
    const pdf = (bytes: number, type = "application/pdf", name = "cv.pdf") => new File([new Uint8Array(bytes)], name, { type });
    it("accepts a small PDF", () => {
        accepts(PortfolioFileSchema, pdf(10));
    });
    it("rejects no file, an empty file, a non-PDF and a file over 10 MB", () => {
        rejects(PortfolioFileSchema, null, /No file/);
        rejects(PortfolioFileSchema, pdf(0), /No file/);
        rejects(PortfolioFileSchema, pdf(10, "text/html", "x.html"), /PDF/);
        rejects(PortfolioFileSchema, pdf(10 * 1024 * 1024 + 1), /10 MB/);
    });
});

describe("formFields", () => {
    it("keeps string fields and drops files", () => {
        const fd = new FormData();
        fd.set("a", "1");
        fd.set("file", new File(["x"], "x.pdf"));
        assert.deepEqual(formFields(fd), { a: "1" });
    });
});
