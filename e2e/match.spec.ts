import { test, expect, createUser, signedIn } from "./fixtures";

// Two browser contexts = two people with separate cookies, like two phones.
test("mutual like: match modal, both match lists, no second swipe", async ({ browser }, info) => {
    const topic = `match-${info.project.name}-${info.repeatEachIndex}`;
    const a = await createUser(info, { tag: "match-a", role: "candidate", name: "Avery Candidate", topic });
    const b = await createUser(info, { tag: "match-b", role: "referrer", name: "Blake Referrer", topic });

    const pageA = await signedIn(browser, info, a);
    await pageA.goto("/candidate/discover");
    await pageA.getByRole("button", { name: `Like ${b.name}` }).click();
    await expect(pageA.getByRole("button", { name: `Like ${b.name}` })).toHaveCount(0);
    // A one-sided like is not a match.
    await expect(pageA.getByRole("dialog")).toHaveCount(0);

    const pageB = await signedIn(browser, info, b);
    await pageB.goto("/referrer/discover");
    await pageB.getByRole("button", { name: `Like ${a.name}` }).click();

    const modal = pageB.getByRole("dialog", { name: "It's a match" });
    await expect(modal).toBeVisible();
    await expect(modal).toContainText(`${b.name} and ${a.name} liked each other.`);
    // ANTHROPIC_API_KEY is unset in the e2e server, so this is the template text.
    await expect(modal).toContainText("This match scores highest on");
    await modal.getByRole("button", { name: "Keep swiping" }).click();

    await pageB.goto("/referrer/dashboard");
    await expect(pageB.getByText(a.name)).toBeVisible();
    await pageA.goto("/candidate/matches");
    await expect(pageA.getByRole("heading", { name: b.name })).toBeVisible();

    // Neither deck offers the other person again.
    await pageA.goto("/candidate/discover");
    await expect(pageA.getByRole("heading", { name: "Find a referrer" })).toBeVisible();
    await expect(pageA.getByRole("button", { name: `Like ${b.name}` })).toHaveCount(0);
    await pageB.goto("/referrer/discover");
    await expect(pageB.getByRole("button", { name: `Like ${a.name}` })).toHaveCount(0);
});
