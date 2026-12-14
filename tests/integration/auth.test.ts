import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    ANON, API, APP, SERVICE, confirmLink, confirmedUser, cookiesFrom, gotrue, location, mailsTo,
    passwordLogin, postForm, uniqueEmail,
} from "./helpers.ts";

const PW = "first-password-1";
const NEW_PW = "second-password-2";

describe("sign up -> email confirm -> login", () => {
    it("GoTrue signup sends a confirm link; /auth/confirm signs in and goes to /onboarding", async () => {
        const email = uniqueEmail("signup-api");
        const signup = await gotrue("/signup", { email, password: PW });
        assert.equal(signup.status, 200, await signup.clone().text());

        // Before confirming, the app's login explains why it refuses.
        const early = await postForm("/auth/login", { email, password: PW });
        assert.equal(early.status, 303);
        assert.equal(location(early), "/login?error=unconfirmed");

        const link = await confirmLink(email, /Confirm/);
        assert.ok(link.startsWith(`${APP}/auth/confirm?token_hash=`), link);
        assert.match(link, /type=email/);

        const confirm = await fetch(link, { redirect: "manual" });
        assert.equal(confirm.status, 303);
        assert.equal(location(confirm), "/onboarding");
        const cookie = cookiesFrom(confirm);
        assert.match(cookie, /sb-[^=]+-auth-token/);

        // The session cookie is accepted by the protected page.
        const onboarding = await fetch(`${APP}/onboarding`, { headers: { cookie }, redirect: "manual" });
        assert.equal(onboarding.status, 200);

        // The link is single-use.
        const again = await fetch(link, { redirect: "manual" });
        assert.equal(location(again), "/login?error=link");

        const login = await postForm("/auth/login", { email, password: PW });
        assert.equal(login.status, 303);
        assert.equal(location(login), "/onboarding");
        assert.match(cookiesFrom(login), /sb-[^=]+-auth-token/);
    });

    it("the app's /signup form sends the same kind of link (PKCE client) and it works", async () => {
        const email = uniqueEmail("signup-form");
        const res = await postForm("/auth/signup", { email, password: PW });
        assert.equal(res.status, 303);
        assert.equal(location(res), "/signup?sent=1");
        const confirm = await fetch(await confirmLink(email, /Confirm/), { redirect: "manual" });
        assert.equal(location(confirm), "/onboarding");
        assert.equal((await passwordLogin(email, PW)).status, 200);
    });

    it("/signup refuses a short password before calling GoTrue", async () => {
        const res = await postForm("/auth/signup", { email: uniqueEmail("short"), password: "1234567" });
        assert.equal(location(res), "/signup?error=password");
    });

    it("login with the wrong password fails", async () => {
        const email = await confirmedUser("wrong-pw", PW);
        assert.equal((await passwordLogin(email, "not-the-password")).status, 400);
        const res = await postForm("/auth/login", { email, password: "not-the-password" });
        assert.equal(res.status, 303);
        assert.equal(location(res), "/login?error=invalid");
        assert.doesNotMatch(cookiesFrom(res), /auth-token/);
    });

    it("login honours a safe next and ignores an unsafe one", async () => {
        const email = await confirmedUser("next", PW);
        assert.equal(location(await postForm("/auth/login", { email, password: PW, next: "/settings" })), "/settings");
        assert.equal(location(await postForm("/auth/login", { email, password: PW, next: "//evil.com" })), "/onboarding");
    });
});

describe("forgot password -> reset -> login", () => {
    it("recovery link signs in to /reset-password; the new password replaces the old", async () => {
        const email = await confirmedUser("reset", PW);
        const forgot = await postForm("/auth/forgot-password", { email });
        assert.equal(forgot.status, 303);
        assert.equal(location(forgot), "/forgot-password?sent=1");

        const link = await confirmLink(email, /Reset/);
        assert.match(link, /type=recovery/);
        const confirm = await fetch(link, { redirect: "manual" });
        assert.equal(location(confirm), "/reset-password");
        const cookie = cookiesFrom(confirm);

        const page = await fetch(`${APP}/reset-password`, { headers: { cookie }, redirect: "manual" });
        assert.equal(page.status, 200);

        const mismatch = await postForm("/auth/reset-password", { password: NEW_PW, confirm: "something-else" }, cookie);
        assert.equal(location(mismatch), "/reset-password?error=mismatch");

        const update = await postForm("/auth/reset-password", { password: NEW_PW, confirm: NEW_PW }, cookie);
        assert.equal(update.status, 303);
        assert.equal(location(update), "/");

        assert.equal((await passwordLogin(email, PW)).status, 400, "old password still works");
        assert.equal((await passwordLogin(email, NEW_PW)).status, 200, "new password refused");
    });

    it("an unknown email gets the identical response and no mail", async () => {
        const known = await confirmedUser("known", PW);
        const unknown = uniqueEmail("nobody");
        const a = await postForm("/auth/forgot-password", { email: known });
        const b = await postForm("/auth/forgot-password", { email: unknown });
        assert.equal(a.status, b.status);
        assert.equal(a.headers.get("location"), b.headers.get("location"));
        assert.equal(await a.text(), await b.text());
        await confirmLink(known, /Reset/); // the known one really was sent
        assert.equal((await mailsTo(unknown)).length, 0);
    });

    it("/reset-password without a session goes to login", async () => {
        const res = await fetch(`${APP}/reset-password`, { redirect: "manual" });
        assert.equal(res.status, 307);
        assert.equal(location(res), "/login?next=%2Freset-password");
    });
});

describe("logout", () => {
    it("is POST only and refuses cross-site posts", async () => {
        assert.equal((await fetch(`${APP}/auth/logout`, { redirect: "manual" })).status, 405);
        assert.equal((await fetch(`${APP}/logout`, { redirect: "manual" })).status, 404);
        const evil = await postForm("/auth/logout", {}, "", { origin: "https://evil.example" });
        assert.equal(evil.status, 403);
    });

    it("POST clears the session cookie", async () => {
        const email = await confirmedUser("logout", PW);
        const cookie = cookiesFrom(await postForm("/auth/login", { email, password: PW }));
        const out = await postForm("/auth/logout", {}, cookie, { origin: APP });
        assert.equal(out.status, 303);
        assert.equal(location(out), "/login");
        const cleared = out.headers.getSetCookie().filter((c) => /auth-token/.test(c));
        assert.ok(cleared.length > 0 && cleared.every((c) => /Max-Age=0/i.test(c)), cleared.join("\n"));
    });
});

describe("data API through the gateway", () => {
    it("anon key cannot read profiles.email", async () => {
        const res = await fetch(`${API}/rest/v1/profiles?select=email`, {
            headers: { apikey: ANON, authorization: `Bearer ${ANON}` },
        });
        assert.equal(res.status, 401);
        assert.equal(((await res.json()) as { code: string }).code, "42501");
    });

    it("running the seed twice leaves row counts unchanged", async () => {
        const tables = ["profiles", "candidate_profiles", "referrer_profiles", "jobs"];
        const counts = async () =>
            Promise.all(
                tables.map(async (t) => {
                    const res = await fetch(`${API}/rest/v1/${t}?select=*`, {
                        method: "HEAD",
                        headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, prefer: "count=exact" },
                    });
                    assert.equal(res.status, 200, t);
                    return Number(res.headers.get("content-range")?.split("/")[1]);
                }),
            );
        const seed = async () => {
            const res = await fetch(`${APP}/api/seed`, { method: "POST", headers: { "x-seed-secret": process.env.SEED_SECRET ?? "" } });
            assert.equal(res.status, 200, await res.text());
        };
        await seed();
        const first = await counts();
        assert.ok(first[0] > 0, "seed created no profiles");
        await seed();
        assert.deepEqual(await counts(), first);
    });
});
