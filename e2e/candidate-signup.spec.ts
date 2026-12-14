import { test, expect, admin, emailFor, onboard, signUpThroughUi } from "./fixtures";

test("candidate: signup, email confirm, onboarding, deck shows a seeded referrer", async ({ page }, info) => {
    await signUpThroughUi(page, emailFor("signup-cand", info));
    await onboard(page, "candidate", "Casey Newcomer");

    const { data, error } = await admin().from("profiles").select("full_name").eq("role", "referrer").like("email", "%@vouch-demo.test");
    if (error) throw error;
    const seeded = new Set(data.map((p) => p.full_name as string));
    expect(seeded.size).toBeGreaterThan(0);

    await page.goto("/candidate/discover");
    // Other tests' referrers can be in the deck too; pass until a seeded one is on top.
    const like = page.getByRole("button", { name: /^Like / });
    for (let i = 0; i < 20; i++) {
        const name = (await like.getAttribute("aria-label"))!.slice("Like ".length);
        if (seeded.has(name)) return;
        await page.getByRole("button", { name: `Pass on ${name}` }).click();
        await expect(page.getByRole("button", { name: `Like ${name}` })).toHaveCount(0);
    }
    throw new Error("no seeded referrer in the first 20 cards");
});
