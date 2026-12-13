import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { delegatedDesk, delegatedWork } from "../test/fixtures/delegated";
import { readyEmptySnapshot, uncoveredSnapshot } from "../test/fixtures/wall-live-work";

const origin = "http://127.0.0.1:20938";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en" });
    page.setDefaultTimeout(4500);
    await page.clock.install();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    let reading: typeof delegatedWork | null = delegatedWork;
    let desk: typeof delegatedDesk | null = delegatedDesk;
    let reads = 0;
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
        case "/api/desk": return desk ? route.fulfill({ json: desk }) : route.fulfill({ status: 503 });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/live-work":
          reads++;
          return reading ? route.fulfill({ json: reading }) : route.fulfill({ status: 503 });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const open = page.getByRole("button", { name: "Delegated work", exact: true });
    const panel = page.getByRole("region", { name: "Delegated work" });
    await open.waitFor();
    assert.equal(reads, 0);
    await open.click();
    await panel.locator("summary").filter({ hasText: "Blocked" }).click();
    await panel.getByText("The checkout is missing.").waitFor();
    await panel.getByText(/Ask the owner/).waitFor();
    assert.equal(await panel.getByRole("link").getAttribute("href"), "https://github.com/example/demo/issues/24");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    desk = { ...delegatedDesk, items: delegatedDesk.items.map(item => ({ ...item, freshness: "stale" })) };
    await page.clock.fastForward(POLL_MS + 100);
    await panel.getByText(/Task details are out of date/).waitFor();
    assert.equal(await panel.getByRole("link").count(), 0);
    desk = null;
    await page.clock.fastForward(POLL_MS + 100);
    await panel.getByText(/Task details are unavailable/).waitFor();
    assert.equal(await panel.getByText(/No reason was supplied/).count(), 0);
    desk = delegatedDesk;
    await page.clock.fastForward(POLL_MS + 100);
    await panel.getByText(/Ask the owner/).waitFor();
    await page.getByRole("button", { name: "Back to Day", exact: true }).click();
    assert.equal(await panel.count(), 0);
    await open.click();
    await panel.getByText("Working").waitFor();
    reading = uncoveredSnapshot;
    await page.clock.fastForward(POLL_MS + 100);
    await panel.getByText(/Missing or out of date/).waitFor();
    assert.equal(await panel.locator("summary").count(), 0);
    reading = null;
    await page.clock.fastForward(POLL_MS + 100);
    await panel.getByText(/Could not read delegated work/).waitFor();
    reading = readyEmptySnapshot;
    await page.clock.fastForward(POLL_MS + 100);
    await panel.getByText("No runs to show").waitFor();
    assert.deepEqual(errors, []);
    console.log(`Day at ${width}px opened the blocker, returned, distinguished missing sources, outage and recovery. No mutations.`);
    await page.close();
  }
} finally {
  await browser.close();
}
