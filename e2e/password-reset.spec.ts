import { test, expect, createUser, emailFor, login, mailLink } from "./fixtures";

const SENT = "If an account exists for that email, we sent a link to reset your password.";

test("password reset: forgot form, mail link, new password works; unknown email gets the same message", async ({ page, browser }, info) => {
    const user = await createUser(info, { tag: "reset", role: "candidate", name: "Robin Reset" });

    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    const notice = page.getByRole("status").filter({ hasText: SENT });
    await expect(notice).toBeVisible();
    const knownText = await notice.textContent();

    await page.goto(await mailLink(user.email, /Reset your Vouch password/));
    await expect(page).toHaveURL(/\/reset-password$/);
    const newPassword = "brand-new-password-2";
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page.getByLabel("Confirm new password").fill(newPassword);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page).not.toHaveURL(/reset-password/);

    // Fresh context: the old password fails, the new one signs in.
    const context = await browser.newContext();
    const other = await context.newPage();
    await other.goto("/login");
    await other.getByLabel("Email").fill(user.email);
    await other.getByLabel("Password").fill(user.password);
    await other.getByRole("button", { name: "Sign in" }).click();
    await expect(other.getByRole("alert").filter({ hasText: "Wrong email or password." })).toBeVisible();
    await login(other, { email: user.email, password: newPassword });
    await expect(other).toHaveURL(/\/candidate/);
    await context.close();

    // Unknown address: identical message, so the form can't be used to probe for accounts.
    await page.context().clearCookies();
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(emailFor("nobody", info));
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("status").filter({ hasText: SENT })).toHaveText(knownText!);
});
