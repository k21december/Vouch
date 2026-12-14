import { test, expect, createUser, login } from "./fixtures";

test("auth gates: login redirect with next, role guard, POST logout ends the session", async ({ page }, info) => {
    for (const path of ["/candidate/discover", "/referrer/discover"]) {
        await page.goto(path);
        await expect(page).toHaveURL(`/login?next=${encodeURIComponent(path)}`);
    }

    const user = await createUser(info, { tag: "gates", role: "candidate", name: "Gale Gate" });
    await login(page, user);
    for (const path of ["/referrer/discover", "/referrer/dashboard", "/referrer/profile", "/referrer/post-job"]) {
        await page.goto(path);
        await expect(page, `candidate was let into ${path}`).not.toHaveURL(/\/referrer/);
        await expect(page).toHaveURL(/\/candidate/);
    }

    await page.goto("/settings");
    await page.getByRole("button", { name: "Log Out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/candidate/discover");
    await expect(page).toHaveURL(`/login?next=${encodeURIComponent("/candidate/discover")}`);
});
