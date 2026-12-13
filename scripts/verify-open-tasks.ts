import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { served, view } from "../test/fixtures/desk";
import { openTasksFixture } from "../test/fixtures/outline";
import { POLL_MS } from "../src/ui/queue/use-desk";

const browser = await chromium.launch();
const origin = "http://127.0.0.1:20937";
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en" });
    const { day: fixture, room } = openTasksFixture();
    const errors: string[] = [];
    let offline = false;
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install();
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
        case "/api/desk": return route.fulfill({ json: view() });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/my-day": return offline ? route.fulfill({ status: 503, json: { error: "Offline" } }) : route.fulfill({ json: served(fixture) });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const click = async (name: string) => page.getByRole("button", { name, exact: true }).click();
    const count = async (n: number) => {
      await page.getByRole("heading", { name: `Open tasks · ${n} open` }).waitFor();
      assert.equal(await page.locator("[data-open-task]").count(), n);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    };
    await click("Everything");
    await click("Work");
    await click("Open tasks");
    await count(7);
    assert.equal(await page.locator("[data-open-task]").filter({ hasText: "Book the room" }).count(), 2);
    await page.locator('[data-open-task="room"]').click();
    await page.getByRole("heading", { name: "Book the room" }).waitFor();
    await click("‹ Committee");
    await page.getByRole("heading", { name: "Committee" }).waitFor();
    room.title = "Confirm the room";
    fixture.revision++;
    await click("Open tasks");
    await page.locator('[data-open-task="room"]').filter({ hasText: room.title }).waitFor();
    await count(7);
    room.done = true;
    fixture.revision++;
    await page.clock.fastForward(POLL_MS + 100);
    await count(6);
    assert.equal(await page.locator('[data-open-task="room"]').count(), 0);
    room.done = false;
    fixture.revision++;
    await click("Reload");
    await count(7);
    offline = true;
    await click("Reload");
    await page.getByText(/out of date/).waitFor();
    offline = false;
    await click("Reload");
    await count(7);
    await click("Hierarchy");
    await page.getByRole("heading", { name: "Work", exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(width, "7 open / detail / parent / 7 / 6 / 7 / stale / recovered / hierarchy");
    await page.close();
  }
} finally {
  await browser.close();
}
