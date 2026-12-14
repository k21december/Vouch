import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { test, createUser, login, matchPair, type Role } from "./fixtures";
import { expectNoBrokenImages, expectNoHorizontalScroll, scrollToBottom } from "./layout-checks";

// Phone size in both projects: on desktop this is a narrow window without touch/isMobile.
test.use({ viewport: { width: 390, height: 844 } });

/** Screenshot to test-results/screens/<project>-<name>.png; scripts/check-e2e.sh checks each exists. */
async function check(page: Page, info: TestInfo, name: string, url: string) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await scrollToBottom(page);
    await page.screenshot({ path: path.join(info.project.outputDir, "screens", `${info.project.name}-${name}.png`), fullPage: true });
    await expectNoHorizontalScroll(page, name);
    await expectNoBrokenImages(page, name);
}

test("layout: public pages and onboarding at 390x844", async ({ page }, info) => {
    for (const [name, url] of [["landing", "/"], ["login", "/login"], ["signup", "/signup"], ["forgot", "/forgot-password"]]) {
        await check(page, info, name, url);
    }
    await login(page, await createUser(info, { tag: "layout-new", role: null, name: "" }));
    await check(page, info, "onboarding", "/onboarding");
});

for (const role of ["candidate", "referrer"] as Role[]) {
    test(`layout: ${role} pages at 390x844`, async ({ page }, info) => {
        const me = await createUser(info, { tag: `layout-${role}`, role, name: `Lay ${role}` });
        const other = await createUser(info, { tag: `layout-${role}-peer`, role: role === "candidate" ? "referrer" : "candidate", name: "Peer Person" });
        const matchId = role === "candidate" ? await matchPair(me, other) : await matchPair(other, me);
        await login(page, me);
        const pages: [string, string][] = [
            ["discover", `/${role}/discover`],
            ["matches", role === "candidate" ? "/candidate/matches" : "/referrer/dashboard"],
            ["chat", `/matches/${matchId}`],
            ["profile", `/${role}/profile`],
            ["settings", "/settings"],
        ];
        for (const [name, url] of pages) await check(page, info, `${role}-${name}`, url);
    });
}
