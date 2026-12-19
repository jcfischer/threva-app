import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { DAY, STARTED, view } from "../test/fixtures/desk";
import { blockers } from "../test/fixtures/blocked";

const origin = "http://127.0.0.1:20938";
const issue = "https://github.com/example/demo/issues/4";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en" });
    page.setDefaultTimeout(4500);
    await page.clock.install();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const desk = view({ items: [blockers.setup], myDay: { ...STARTED, date: DAY, items: [] } });
    await page.context().route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.href === issue && route.request().method() === "GET" && route.request().isNavigationRequest()) {
        return route.fulfill({ contentType: "text/html", body: "<title>Synthetic issue</title>" });
      }
      if (url.origin !== origin || route.request().method() !== "GET") {
        errors.push(`${route.request().method()} ${url.pathname}`);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
        case "/api/desk": return route.fulfill({ json: desk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const views = page.getByRole("group", { name: "View", exact: true });
    await views.getByRole("button", { name: "Development", exact: true }).click();
    const development = page.getByRole("region", { name: "Development", exact: true });
    const card = development.locator(".card").filter({ has: page.locator(".agent-report") });
    const checkWidth = async () => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); };
    await card.getByText(blockers.setup.why).waitFor();
    await card.getByText(/A task is a reminder/).waitFor();
    await card.getByText(/no direct worker action/).waitFor();
    await card.getByRole("button", { name: "Make it a task" }).waitFor();
    assert.equal(await card.getByRole("textbox").count(), 0);
    const [popup] = await Promise.all([page.waitForEvent("popup"), card.getByRole("link").click()]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), issue);
    assert.equal(await popup.title(), "Synthetic issue");
    await popup.close();
    assert.deepEqual(errors, []);
    const report = card.getByText(/worktree not found/);
    assert.equal(await report.isVisible(), false);
    await card.locator("summary").click();
    await report.waitFor();
    await checkWidth();
    await card.locator("summary").click();
    desk.items = [blockers.conditional];
    await page.clock.fastForward(POLL_MS + 100);
    await card.getByText(blockers.conditional.why).waitFor();
    await card.getByText(/If required/).waitFor();
    await card.getByRole("textbox").waitFor();
    await checkWidth();
    desk.items = [blockers.decision];
    await page.clock.fastForward(POLL_MS + 100);
    await card.getByText("CSV or JSON?").waitFor();
    await card.getByText(/Sending your decision asks the worker to resume/).waitFor();
    await card.getByRole("textbox").fill("CSV");
    assert.equal(await card.getByRole("button", { name: "Decide and tell the agent" }).isEnabled(), true);
    await checkWidth();
    assert.deepEqual(errors, []);
    console.log(`Development at ${width}px opened the intercepted issue and showed setup, conditional guidance and ordinary decision. No mutations.`);
    await page.close();
  }
} finally {
  await browser.close();
}
