// Phone-layout assertions (soft: a page keeps going so every screenshot is taken,
// the test still fails). No stack or env needed, so the gate's self-test
// (scripts/check-e2e.sh --self-test) can run them against a bare HTML page.
import { expect, type Page } from "@playwright/test";

/** Scroll to the bottom in viewport steps so lazy images start loading, then wait for every image to settle. */
export async function scrollToBottom(page: Page) {
    await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 50));
        }
        window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
}

export async function expectNoHorizontalScroll(page: Page, label: string) {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
    }));
    expect.soft(scrollWidth, `${label} scrolls sideways (scrollWidth ${scrollWidth} > clientWidth ${clientWidth})`).toBeLessThanOrEqual(clientWidth);
}

export async function expectNoBrokenImages(page: Page, label: string) {
    const broken = await page.evaluate(() =>
        Array.from(document.images).filter((img) => img.naturalWidth === 0).map((img) => img.currentSrc || img.src),
    );
    expect.soft(broken, `${label} has broken images`).toEqual([]);
}
