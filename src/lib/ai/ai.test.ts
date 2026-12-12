import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
    toSafeProfile,
    matchExplanationPrompt,
    profileSuggestionPrompt,
    replySuggestionPrompt,
} from "./prompts.ts";
import { complete } from "./client-core.ts";
import {
    explainMatch,
    suggestProfileEdits,
    suggestReplies,
} from "./index.ts";
import { underDailyCap } from "./limit.ts";

describe("toSafeProfile", () => {
    test("keeps allowed keys and drops email, phone, id, settings", () => {
        const input = {
            role: "candidate",
            full_name: "Jane Doe",
            headline: "Engineer",
            title: "Senior Engineer",
            company: "Acme",
            seniority: "senior",
            skills: ["TypeScript", "React"],
            interests: ["AI"],
            target_roles: ["Staff Engineer"],
            years_experience: 7,
            bio: "I build things",
            email: "x@y.com",
            phone: "555-0100",
            id: "123",
            settings: { notifications: true },
        };

        const result = toSafeProfile(input);

        const expectedKeys = [
            "role",
            "full_name",
            "headline",
            "title",
            "company",
            "seniority",
            "skills",
            "interests",
            "target_roles",
            "years_experience",
            "bio",
        ].sort();
        assert.deepStrictEqual(Object.keys(result).sort(), expectedKeys);
        assert.strictEqual("email" in result, false);
        assert.strictEqual("phone" in result, false);
        assert.strictEqual("id" in result, false);
        assert.strictEqual("settings" in result, false);
    });

    test("handles missing keys gracefully", () => {
        const input = { role: "referrer", headline: "Hiring" };
        const result = toSafeProfile(input);
        assert.deepStrictEqual(result, { role: "referrer", headline: "Hiring" });
    });
});

describe("prompt builders - PII absence", () => {
    const candidateWithPii = {
        role: "candidate",
        full_name: "Jane",
        email: "x@y.com",
        phone: "555-0100",
        skills: ["React"],
    };
    const referrerWithPii = {
        role: "referrer",
        full_name: "John",
        email: "x@y.com",
        phone: "555-0100",
        refer_roles: ["Engineer"],
    };
    const breakdown = { roleAlignment: 0.8, riskReduction: 0.6, intentFit: 0.9 };

    test("matchExplanationPrompt output contains no email or phone", () => {
        const { system, user } = matchExplanationPrompt(
            candidateWithPii,
            referrerWithPii,
            breakdown
        );
        assert.strictEqual(user.includes("x@y.com"), false);
        assert.strictEqual(user.includes("555-0100"), false);
        assert.strictEqual(system.includes("x@y.com"), false);
    });

    test("profileSuggestionPrompt output contains no email or phone", () => {
        const { user } = profileSuggestionPrompt(candidateWithPii, "Engineer");
        assert.strictEqual(user.includes("x@y.com"), false);
        assert.strictEqual(user.includes("555-0100"), false);
    });


});

describe("replySuggestionPrompt - last 10 messages", () => {
    test("includes only the last 10 messages", () => {
        const messages = Array.from({ length: 15 }, (_, i) => ({
            fromMe: i % 2 === 0,
            body: `Msg ${i + 1}`,
        }));
        const { user } = replySuggestionPrompt(messages, "candidate");
        // Check exact message lines to avoid substring matches like "Msg 1" in "Msg 10"
        const lines = user.split("\n").filter((l) => l.startsWith("Me:") || l.startsWith("Them:"));
        const bodies = lines.map((l) => l.split(": ")[1]);
        assert.strictEqual(bodies.includes("Msg 1"), false);
        assert.strictEqual(bodies.includes("Msg 6"), true);
        assert.strictEqual(bodies.includes("Msg 15"), true);
        assert.strictEqual(bodies.length, 10);
    });
});

describe("complete", () => {
    test("returns null when ANTHROPIC_API_KEY is empty", async () => {
        const originalKey = process.env.ANTHROPIC_API_KEY;
        process.env.ANTHROPIC_API_KEY = "";
        let fetchCalled = false;
        const fakeFetch = async () => {
            fetchCalled = true;
            return new Response("ok");
        };
        const result = await complete({
            system: "sys",
            user: "user",
            maxTokens: 100,
            fetchImpl: fakeFetch,
        });
        assert.strictEqual(result, null);
        assert.strictEqual(fetchCalled, false);
        if (originalKey !== undefined) process.env.ANTHROPIC_API_KEY = originalKey;
        else delete process.env.ANTHROPIC_API_KEY;
    });

    test("sends correct URL, headers, model default, and body shape", async () => {
        process.env.ANTHROPIC_API_KEY = "test-key";
        delete process.env.AI_MODEL;

        const captured = { url: "", options: {} as RequestInit };
        const fakeFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
            captured.url = input.toString();
            captured.options = init || {};
            return new Response(
                JSON.stringify({
                    content: [{ type: "text", text: "Hello" }],
                }),
                { status: 200, headers: { "content-type": "application/json" } }
            );
        };

        const result = await complete({
            system: "sys",
            user: "user",
            maxTokens: 100,
            fetchImpl: fakeFetch,
        });

        assert.strictEqual(result, "Hello");
        assert.strictEqual(captured.url, "https://api.anthropic.com/v1/messages");
        assert.strictEqual(captured.options.method, "POST");
        const headers = captured.options.headers as Record<string, string>;
        assert.strictEqual(headers["x-api-key"], "test-key");
        assert.strictEqual(headers["anthropic-version"], "2023-06-01");
        assert.strictEqual(headers["content-type"], "application/json");
        const body = JSON.parse(captured.options.body as string);
        assert.strictEqual(body.model, "claude-haiku-5-5");
        assert.strictEqual(body.max_tokens, 100);
        assert.strictEqual(body.system, "sys");
        assert.deepStrictEqual(body.messages, [{ role: "user", content: "user" }]);
    });

    test("returns null on 500 status", async () => {
        process.env.ANTHROPIC_API_KEY = "test-key";
        const fakeFetch = async () =>
            new Response("Server Error", { status: 500 });
        const result = await complete({
            system: "sys",
            user: "user",
            maxTokens: 100,
            fetchImpl: fakeFetch,
        });
        assert.strictEqual(result, null);
    });

    test("returns null on thrown error", async () => {
        process.env.ANTHROPIC_API_KEY = "test-key";
        const fakeFetch = async () => {
            throw new Error("network error");
        };
        const result = await complete({
            system: "sys",
            user: "user",
            maxTokens: 100,
            fetchImpl: fakeFetch,
        });
        assert.strictEqual(result, null);
    });
});

describe("explainMatch fallback", () => {
    test("falls back to template when complete returns null", async () => {
        const candidate = { role: "candidate", skills: ["React"] };
        const referrer = { role: "referrer", refer_roles: ["Engineer"] };
        const breakdown = { roleAlignment: 0.8, riskReduction: 0.5, intentFit: 0.6 };

        const result = await explainMatch(candidate, referrer, breakdown, {
            complete: async () => null,
        });

        assert.strictEqual(result.includes("role alignment"), true);
        assert.strictEqual(result.includes("0.80"), true);
    });
});

describe("suggestReplies JSON and bullet parsing", () => {
    test("parses valid JSON array", async () => {
        const messages = [{ fromMe: false, body: "Hi" }];
        const result = await suggestReplies(messages, "candidate", {
            complete: async () =>
                JSON.stringify(["Reply 1", "Reply 2", "Reply 3"]),
        });
        assert.deepStrictEqual(result, ["Reply 1", "Reply 2", "Reply 3"]);
    });

    test("parses bulleted non-JSON reply into at most 3 items", async () => {
        const messages = [{ fromMe: false, body: "Hi" }];
        const result = await suggestReplies(messages, "candidate", {
            complete: async () => "- First reply\n- Second reply\n- Third reply\n- Fourth reply",
        });
        assert.deepStrictEqual(result, ["First reply", "Second reply", "Third reply"]);
    });

    test("truncates items to 200 chars", async () => {
        const long = "a".repeat(250);
        const messages = [{ fromMe: false, body: "Hi" }];
        const result = await suggestReplies(messages, "candidate", {
            complete: async () => JSON.stringify([long]),
        });
        assert.strictEqual(result[0].length, 200);
    });
});

describe("suggestProfileEdits fallback", () => {
    test("returns generic tips for empty fields", async () => {
        const profile = { role: "candidate", skills: ["React"] };
        const result = await suggestProfileEdits(profile, "Engineer", {
            complete: async () => null,
        });
        assert.strictEqual(result.length > 0, true);
        assert.strictEqual(result.some((t) => t.includes("headline")), true);
        assert.strictEqual(result.some((t) => t.includes("skills")), true);
        assert.strictEqual(result.some((t) => t.includes("bio")), true);
    });
});

describe("underDailyCap", () => {
    test("returns true at 29 with default cap 30", () => {
        assert.strictEqual(underDailyCap(29), true);
    });

    test("returns false at 30 with default cap 30", () => {
        assert.strictEqual(underDailyCap(30), false);
    });

    test("returns true at 30 with cap 31", () => {
        assert.strictEqual(underDailyCap(30, 31), true);
    });

    test("returns false at 31 with cap 31", () => {
        assert.strictEqual(underDailyCap(31, 31), false);
    });
});