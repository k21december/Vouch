// Helpers for the journeys. Setup goes through the service-role API (fast, and
// not what the test is about); the journey itself goes through the browser.
import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";

export { test, expect } from "@playwright/test";

/** Env from .env.e2e, read on first use: the file is written by local-stack.sh up, after config load. */
export function env(name: string): string {
    if (!process.env[name] && existsSync(".env.e2e")) process.loadEnvFile(".env.e2e");
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set: run bash scripts/local-stack.sh up first`);
    return value;
}

export const MAILPIT = "http://127.0.0.1:54324";
export const PASSWORD = "e2e-password-1";

let adminClient: SupabaseClient | undefined;
export function admin(): SupabaseClient {
    adminClient ??= createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
        auth: { persistSession: false, autoRefreshToken: false },
    });
    return adminClient;
}

async function must<T>(op: PromiseLike<{ data: T; error: { message: string } | null }>, what: string): Promise<T> {
    const { data, error } = await op;
    if (error) throw new Error(`${what}: ${error.message}`);
    return data;
}

/**
 * Fixed address per test instance: the same tag always gives the same email,
 * with the project and repeat index in it so parallel projects and
 * --repeat-each runs never collide. globalSetup wipes users before each run.
 */
export function emailFor(tag: string, info: TestInfo): string {
    return `${tag}.${info.project.name}.r${info.repeatEachIndex}@example.com`;
}

export type Role = "candidate" | "referrer";
export type User = { id: string; email: string; password: string; name: string; role: Role | null; phone: string | null };

/**
 * A confirmed user, onboarded as `role` (or not onboarded when role is null).
 * `topic` is a word put in skills, domains and roles: two users with the same
 * topic score 1.0 with each other, so each is the other's top card even with
 * the seeded people and other tests' users in the deck.
 */
export async function createUser(
    info: TestInfo,
    { tag, role, name, phone = null, topic = tag }: { tag: string; role: Role | null; name: string; phone?: string | null; topic?: string },
): Promise<User> {
    const email = emailFor(tag, info);
    const { data: created, error } = await admin().auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (error || !created.user) throw new Error(`create ${email}: ${error?.message}`);
    const id = created.user.id;
    if (role) {
        await must(
            admin().from("profiles").insert({ id, role, full_name: name, email, phone, previous_state: "onboarding_completed" }),
            "profiles insert",
        );
        const roleRow =
            role === "candidate"
                ? admin().from("candidate_profiles").insert({ user_id: id, seniority: "mid", skills: [topic], domains: [topic], intent_role: topic, impact_score: 100 })
                : admin().from("referrer_profiles").insert({
                      user_id: id, company: "E2E Co", job_title: "Engineer", seniority: "mid",
                      refer_roles: [topic], prefer_skills: [topic], prefer_domains: [topic],
                  });
        await must(roleRow, `${role}_profiles insert`);
    }
    return { id, email, password: PASSWORD, name, role, phone };
}

/** Both like each other through record_swipe, the same function the app calls. Returns the match id. */
export async function matchPair(candidate: User, referrer: User): Promise<string> {
    const swipe = (from: User, to: User) =>
        must(
            admin().rpc("record_swipe", {
                p_swiper: from.id, p_target: to.id, p_liked: true, p_score: 1,
                p_breakdown: { roleAlignment: 1, riskReduction: 1, intentFit: 1 },
            }),
            "record_swipe",
        );
    await swipe(candidate, referrer);
    const rows = (await swipe(referrer, candidate)) as { matched: boolean; match_id: string }[];
    if (!rows[0]?.matched) throw new Error("record_swipe did not create a match");
    return rows[0].match_id;
}

/** Sign in through the real login form; waits until the app has moved off /login. */
export async function login(page: Page, user: { email: string; password: string }) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).not.toHaveURL(/\/login/);
}

/** A fresh browser context (own cookies) signed in as `user`: one per person in two-user journeys. */
export async function signedIn(browser: Browser, info: TestInfo, user: User): Promise<Page> {
    const { viewport, isMobile, hasTouch, baseURL } = info.project.use;
    const context = await browser.newContext({ viewport, isMobile, hasTouch, baseURL });
    const page = await context.newPage();
    await login(page, user);
    return page;
}

/** Poll Mailpit for the newest mail to `email` with a matching subject and return its /auth/confirm link. */
export async function mailLink(email: string, subject: RegExp): Promise<string> {
    for (let i = 0; i < 75; i++) {
        const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
        const { messages } = (await res.json()) as { messages: { ID: string; Subject: string }[] };
        const mail = messages.find((m) => subject.test(m.Subject));
        if (mail) {
            const { HTML } = (await (await fetch(`${MAILPIT}/api/v1/message/${mail.ID}`)).json()) as { HTML: string };
            const href = HTML.match(/href="([^"]*\/auth\/confirm\?[^"]*)"/)?.[1];
            if (!href) throw new Error(`no /auth/confirm link in mail to ${email}`);
            return href.replaceAll("&amp;", "&");
        }
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`no mail matching ${subject} for ${email}`);
}

/** Sign up through the /signup form and follow the confirm link from Mailpit. Ends on /onboarding. */
export async function signUpThroughUi(page: Page, email: string) {
    await page.goto("/signup");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(/^Password/).fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await page.goto(await mailLink(email, /Confirm your Vouch account/));
    await expect(page).toHaveURL(/\/onboarding$/);
}

/** Pick a role and a name on /onboarding. */
export async function onboard(page: Page, role: Role, name: string) {
    await page.getByRole("button", { name: role === "candidate" ? /Candidate/ : /Referrer/ }).click();
    await page.getByLabel("Full name").fill(name);
    await page.getByRole("button", { name: "Continue →" }).click();
    await expect(page).toHaveURL(new RegExp(`/${role}/profile$`));
}
