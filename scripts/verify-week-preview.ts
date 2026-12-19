import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { previewFixture } from "../test/fixtures/week-preview";
import { createI18n, LOCALES } from "../src/ui/i18n";
import { POLL_MS } from "../src/ui/queue/use-desk";

const origin = "http://127.0.0.1:20949";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) for (const locale of LOCALES) {
    const { t } = createI18n(locale);
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale, timezoneId: "America/Los_Angeles", serviceWorkers: "block" });
    page.setDefaultTimeout(4000);
    const { desk, outline, preview } = previewFixture();
    await page.addInitScript(() => {
      const plans: unknown[] = [];
      Object.assign(window, { plans });
      const parse = Object.getOwnPropertyDescriptor(Response.prototype, "json")?.value as (this: Response) => Promise<unknown>;
      Response.prototype.json = async function (this: Response) {
        const value: unknown = await parse.call(this);
        if (this.url && new URL(this.url).pathname === "/api/desk/my-day") plans.push(value);
        return value;
      };
    });
    const plans = () => page.evaluate(() => (window as Window & { plans?: unknown[] }).plans ?? []);
    const storage = () => page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
    const errors: string[] = [];
    const reads: string[] = [];
    let status = 200;
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install({ time: new Date(desk.generatedAt) });
    await page.routeWebSocket("**/*", socket => socket.close());
    await page.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push(request.method() + " " + url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.29.0" } });
        case "/api/desk": return route.fulfill({ json: desk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/my-day": return route.fulfill({ json: outline });
        case "/api/desk/week/preview":
          reads.push(url.search);
          return route.fulfill({ status, json: status === 200 ? preview : {} });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: "dist/ui" + url.pathname })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    await page.getByRole("group", { name: t("view.label") }).getByRole("button", { name: t("view.week") }).click();
    const grid = page.locator(".week-grid");
    await grid.getByText("Renew permit").waitFor();
    const original = await grid.innerHTML();
    const before = await storage();
    const initial = await plans();
    assert(initial.length > 0);
    const unchanged = async () => {
      assert.deepEqual(await storage(), before);
      const copies = await plans();
      assert(copies.length >= initial.length);
      for (const plan of copies) assert.deepEqual(plan, initial[0]);
    };
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const trigger = button(t("week.preview"));
    const panel = page.locator(".week-preview");
    const focus = async (target: typeof trigger) => { assert(await target.evaluate(el => document.activeElement === el)); };
    await trigger.click();
    await panel.getByText("Draft outline", { exact: true }).waitFor();
    assert.deepEqual(reads, ["?revision=" + preview.revision]);
    assert.equal(await panel.locator("[data-preview-date]").count(), 7);
    assert.equal(await grid.innerHTML(), original);
    assert.equal(await grid.locator(".calendar-gap").count(), 1);
    await grid.locator('[data-week-date="2027-03-10"] .calendar-gap').waitFor();
    for (const content of ["45", "Calendar B", "Waiting for approval", "Check duration", t("week.hold.duration"), t("week.estimateHint"), t("week.off")]) {
      assert((await panel.innerText()).includes(content), content);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const draft = button("Draft outline");
    await draft.press("Enter");
    await panel.getByText("Work", { exact: true }).waitFor();
    await button(t("conversation.back")).press("Enter");
    await focus(draft);
    await button(t("week.hide")).click();
    await unchanged();
    assert.equal(await draft.count(), 0);
    await page.clock.fastForward(POLL_MS + 100);
    assert.equal(await draft.count(), 0);
    assert.equal(reads.length, 1);
    await button(t("week.restore")).click();
    await draft.waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    await focus(trigger);
    await trigger.click();
    await draft.waitFor();
    await panel.getByRole("button", { name: t("time.cancel") }).click();
    await focus(trigger);
    assert.equal(await grid.innerHTML(), original);
    await unchanged();
    await trigger.click();
    await draft.waitFor();
    desk.weekRevision = "b".repeat(64);
    await page.clock.fastForward(POLL_MS + 100);
    await page.getByText(t("week.stale")).waitFor();
    assert.equal(await draft.count(), 0);
    status = 409;
    await trigger.click();
    await page.getByText(t("week.stale")).waitFor();
    status = 503;
    await trigger.click();
    await page.getByText(t("week.failed")).waitFor();
    assert.equal(await grid.innerHTML(), original);
    assert.deepEqual(reads, [preview.revision, preview.revision, preview.revision, desk.weekRevision, desk.weekRevision].map(revision => "?revision=" + revision));
    status = 200;
    preview.revision = desk.weekRevision;
    preview.outlineRevision++;
    await trigger.click();
    await page.getByText(t("week.stale")).waitFor();
    assert.equal(await draft.count(), 0);
    assert.deepEqual(errors, []);
    console.log(width, locale, "seven-day preview, inspect, hide, restore, cancel, stale refresh, refusal, GET only");
    await page.close();
  }
} finally { await browser.close(); }
