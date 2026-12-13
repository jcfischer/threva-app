import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { date, sunday } from "../test/fixtures/day-off";
import { served } from "../test/fixtures/desk";
import { row } from "../test/fixtures/outline";

const origin = "http://127.0.0.1:20948";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en", timezoneId: "America/Los_Angeles" });
    page.setDefaultTimeout(4000);
    let desk = sunday("proposed");
    await page.clock.install({ time: new Date(desk.generatedAt) });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.context().route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push(`${request.method()} ${url.pathname}`);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.15.0" } });
        case "/api/desk": return route.fulfill({ json: desk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/my-day": return route.fulfill({ json: served({ date, revision: 1, outline: row("root") }) });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const section = page.getByRole("region", { name: "Day off" });
    const card = page.locator(".cards .card");
    const keys = () => section.locator("[data-day-key]").evaluateAll(rows => rows.map(el => el.getAttribute("data-day-key")));
    const primary = ["d:pin", "d:deadline", "d:personal"];
    const full = [...primary, "d:routine", ...desk.items.map(item => "i:" + item.key)];
    const checkWidth = async () => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); };
    await section.getByText("Submit renewal").waitFor();
    assert.equal(await section.getByRole("button", { name: "Submit renewal" }).count(), 0);
    assert.deepEqual(await keys(), primary);
    await page.locator(".day-brief-gap").filter({ hasText: "sample" }).waitFor();
    await checkWidth();
    await section.getByRole("button", { name: "21 set aside" }).click();
    assert.deepEqual(await keys(), full);
    await section.getByRole("button", { name: "Question 4", exact: true }).click();
    await card.getByText("Question 4", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Let it move" }).click();
    const expanded = section.getByRole("button", { name: "21 set aside", expanded: true });
    await expanded.waitFor();
    const update = async (title: string) => {
      const prompt = desk.items.find(item => item.key === "prompt-8");
      assert(prompt);
      prompt.title = title;
      await page.clock.fastForward(POLL_MS + 100);
      await section.getByRole("button", { name: title, exact: true }).waitFor();
      assert.deepEqual(await keys(), full);
    };
    await update("Updated while expanded");
    await expanded.waitFor();
    await section.getByRole("button", { name: "Show all" }).click();
    assert.deepEqual(await keys(), full);
    desk = sunday("started");
    await update("Updated during Show all");
    await card.getByText("Book tickets", { exact: true }).waitFor();
    assert.deepEqual(await keys(), full);
    await checkWidth();
    await section.getByRole("button", { name: "Focus" }).click();
    assert.deepEqual(await keys(), primary);
    await section.getByRole("button", { name: "21 set aside", expanded: false }).waitFor();
    delete desk.dayOff;
    await page.clock.fastForward(POLL_MS + 100);
    await section.waitFor({ state: "detached" });
    await card.getByText("Question 0", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(`${width}px proposed and started, all 24 references, source warning, direct inspection, separate expansion and Show all refreshes, Focus reset, normal queue and no writes`);
    await page.close();
  }
} finally {
  await browser.close();
}
