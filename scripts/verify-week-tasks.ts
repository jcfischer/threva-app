import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { busy, midnight, weekDay, weekDesk, weekTasks } from "../test/fixtures/week";

const origin = "http://127.0.0.1:20932";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en", timezoneId: "America/Los_Angeles" });
    page.setDefaultTimeout(4500);
    await page.clock.install();
    let day = weekDay(false);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
        case "/api/desk": return route.fulfill({ json: weekDesk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/my-day": return route.fulfill({ json: day });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const week = page.getByRole("group", { name: "View" }).getByRole("button", { name: "Week" });
    const tasks = page.locator(`[data-week-date="${busy}"] .week-row`);
    await week.click();
    await tasks.first().waitFor();
    assert.equal(await tasks.count(), 1);
    assert.equal(await page.locator("[data-week-date]").count(), 7);
    assert.equal(await page.locator(`[data-week-date="${midnight}"] .week-row`).textContent(), "Arrivalstarts today");
    day = weekDay(true);
    await page.clock.fastForward(POLL_MS + 100);
    await tasks.nth(5).waitFor();
    assert.equal(await page.locator(".week-row").count(), 7);
    for (const task of weekTasks) {
      const button = tasks.filter({ hasText: task.title });
      await button.click();
      await page.getByRole("heading", { name: task.title, exact: true }).waitFor();
      await week.click();
      await button.waitFor();
      assert(await button.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth;
      }), "Week lost the selected day after opening a row");
    }
    assert.deepEqual(errors, []);
    console.log(`${width}px: seven days, six nested tasks opened and restored after refresh, local midnight start verified`);
    await page.close();
  }
} finally {
  await browser.close();
}
