import { test, expect, createUser, matchPair, signedIn, type User } from "./fixtures";

async function matchedPair(info: Parameters<typeof createUser>[0], tag: string) {
    const a = await createUser(info, { tag: `${tag}-a`, role: "candidate", name: "Ari Chat" });
    const b = await createUser(info, { tag: `${tag}-b`, role: "referrer", name: "Bo Chat" });
    return { a, b, matchId: await matchPair(a, b) };
}

const send = async (page: import("@playwright/test").Page, text: string) => {
    await page.getByRole("textbox", { name: "Message" }).fill(text);
    await page.getByRole("button", { name: "Send" }).click();
};
const messages = (page: import("@playwright/test").Page) => page.getByRole("list", { name: "Messages" });

test("chat: A's message shows for A, and for B after reload; bad messages are refused", async ({ browser }, info) => {
    const { a, b, matchId } = await matchedPair(info, "chat");
    const pageA = await signedIn(browser, info, a);
    await pageA.goto(`/matches/${matchId}`);
    await expect(pageA.getByRole("heading", { name: b.name })).toBeVisible();

    await send(pageA, "Hi Bo, could you refer me?");
    await expect(messages(pageA)).toContainText("Hi Bo, could you refer me?");

    const pageB = await signedIn(browser, info, b);
    await pageB.goto(`/matches/${matchId}`);
    await expect(messages(pageB)).toContainText("Hi Bo, could you refer me?");

    await pageA.getByRole("textbox", { name: "Message" }).fill("");
    await pageA.getByRole("button", { name: "Send" }).click();
    await expect(pageA.getByRole("alert").filter({ hasText: "Message can't be empty" })).toBeVisible();

    await send(pageA, "x".repeat(2001));
    await expect(pageA.getByRole("alert").filter({ hasText: "Message must be at most 2000 characters" })).toBeVisible();

    // Neither bad message was stored.
    await pageA.reload();
    await expect(messages(pageA).getByRole("listitem").filter({ hasText: /\S/ })).toHaveCount(1);
});

// Needs Supabase Realtime, which the local stack doesn't run. Run against a hosted project with E2E_LIVE=1.
test("chat: B sees A's message without reloading @live", async ({ browser }, info) => {
    test.skip(!process.env.E2E_LIVE, "Realtime is not in the local stack");
    const { a, b, matchId }: { a: User; b: User; matchId: string } = await matchedPair(info, "live");
    const pageB = await signedIn(browser, info, b);
    await pageB.goto(`/matches/${matchId}`);
    const pageA = await signedIn(browser, info, a);
    await pageA.goto(`/matches/${matchId}`);
    await send(pageA, "live hello");
    await expect(messages(pageB)).toContainText("live hello");
});
