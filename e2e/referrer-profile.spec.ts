import { test, expect, emailFor, onboard, signUpThroughUi } from "./fixtures";

test("referrer: signup, onboarding, profile edit rejects bad input and keeps good input", async ({ page }, info) => {
    await signUpThroughUi(page, emailFor("signup-ref", info));
    await onboard(page, "referrer", "Riley Referrer");

    const company = page.getByLabel("Company");
    await company.fill("x".repeat(101));
    await page.getByLabel("Job Title").fill("Staff Engineer");
    await page.getByRole("button", { name: "Save Profile →" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Company must be at most 100 characters" })).toBeVisible();

    await company.fill("Northwind Labs");
    await page.getByLabel("Seniority").selectOption("senior");
    await page.getByRole("button", { name: "Save Profile →" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Profile saved" })).toBeVisible();

    await page.goto("/referrer/profile");
    await expect(page.getByLabel("Company")).toHaveValue("Northwind Labs");
    await expect(page.getByLabel("Job Title")).toHaveValue("Staff Engineer");
    await expect(page.getByLabel("Seniority")).toHaveValue("senior");
});
