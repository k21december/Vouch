import { test, expect, createUser, login, matchPair } from "./fixtures";

// Every response body A's browser receives (HTML, RSC payloads, server action
// replies, Supabase REST) while browsing deck, matches and chat must not
// contain B's email or phone.
test("privacy: the other person's email and phone never reach the browser", async ({ page }, info) => {
    const topic = `privacy-${info.project.name}-${info.repeatEachIndex}`;
    const a = await createUser(info, { tag: "priv-a", role: "candidate", name: "Pat Private", topic });
    const b = await createUser(info, { tag: "priv-b", role: "referrer", name: "Quinn Secret", phone: "6175550123", topic });
    // A second referrer with the same topic stays unmatched, so B shows in matches/chat and C in the deck.
    const c = await createUser(info, { tag: "priv-c", role: "referrer", name: "Cameron Hidden", phone: "6175550456", topic });
    const matchId = await matchPair(a, b);

    const bodies: Promise<string>[] = [];
    page.on("response", (res) => bodies.push(res.body().then((buf) => buf.toString("utf8"), () => "")));

    await login(page, a);
    await page.goto("/candidate/discover");
    await expect(page.getByRole("button", { name: `Like ${c.name}` })).toBeVisible();
    await page.goto("/candidate/matches");
    await expect(page.getByRole("heading", { name: b.name })).toBeVisible();
    await page.goto(`/matches/${matchId}`);
    await expect(page.getByRole("heading", { name: b.name })).toBeVisible();
    await page.getByRole("textbox", { name: "Message" }).fill("hello");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("list", { name: "Messages" })).toContainText("hello");
    await page.waitForLoadState("networkidle");

    const all = (await Promise.all(bodies)).join("\n");
    // Positive control: the recording did capture the other people's data.
    expect(all).toContain(b.name);
    expect(all).toContain(c.name);
    for (const secret of [b.email, b.phone!, c.email, c.phone!]) expect(all, `leaked ${secret}`).not.toContain(secret);
});
