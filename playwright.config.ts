import { defineConfig } from "@playwright/test";

// Journeys run against a production build (scripts/e2e-server.sh) on the local
// stack. Every test makes its own users, so files run in parallel.
export default defineConfig({
    testDir: "e2e",
    globalSetup: "./e2e/global-setup.ts",
    // 0 everywhere: a flaky journey should fail the run, not pass on a retry.
    retries: 0,
    workers: process.env.CI ? 2 : 4,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    reporter: [["list"], ["html", { open: "never" }]],
    use: {
        baseURL: "http://localhost:3100",
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
    },
    projects: [
        {
            name: "mobile",
            use: { browserName: "chromium", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
        },
        {
            name: "desktop",
            use: { browserName: "chromium", viewport: { width: 1280, height: 800 } },
        },
    ],
    webServer: {
        command: "bash scripts/e2e-server.sh",
        url: "http://localhost:3100/api/health",
        timeout: 300_000,
        reuseExistingServer: !process.env.CI,
        stdout: "pipe",
    },
});
