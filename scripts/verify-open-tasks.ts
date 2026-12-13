import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { served, view } from "../test/fixtures/desk";
import { openTasksFixture } from "../test/fixtures/outline";
import { createI18n, LOCALES } from "../src/ui/i18n";
import { POLL_MS } from "../src/ui/queue/use-desk";

const browser = await chromium.launch();
const origin = "http://127.0.0.1:20937";
try {
  for (const width of [390, 1440]) for (const locale of LOCALES) {
    const { t, tn } = createI18n(locale);
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale });
    const { day: fixture, room } = openTasksFixture();
    const errors: string[] = [];
    const sentinel = "taskfilter392sentinel";
    const checkQuery = async () => {
      assert.equal(page.url().toLowerCase().includes(sentinel), false);
      const storage = await page.evaluate(() => [JSON.stringify(localStorage), JSON.stringify(sessionStorage)]);
      for (const values of storage) assert.equal(values.toLowerCase().includes(sentinel), false);
    };
    let offline = false;
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install();
    await page.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if ([request.url(), request.postData() ?? "", JSON.stringify(request.headers())].some(part => part.toLowerCase().includes(sentinel))) {
        errors.push("Query in request");
        return route.abort();
      }
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.15.0" } });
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
      await page.getByRole("heading", { name: `${t("everything.tasks")} · ${tn("everything.openCount", n)}` }).waitFor();
      assert.equal(await page.locator("[data-open-task]").count(), n);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    };
    await click(t("view.everything"));
    await click("Work");
    await click(t("everything.tasks"));
    await count(7);
    assert.equal(await page.locator("[data-open-task]").filter({ hasText: "Book the room" }).count(), 2);
    const search = page.getByRole("searchbox", { name: t("everything.filter") });
    const results = () => page.locator("[data-open-task]").evaluateAll(rows => rows.map(el => el.getAttribute("data-open-task")));
    await search.fill("ROOM");
    await page.getByText(tn("everything.matches", 2)).waitFor();
    assert.deepEqual(await results(), ["plain", "room"]);
    await search.fill("club room");
    assert.deepEqual(await results(), ["room"]);
    await page.locator('[data-open-task="room"]').click();
    await page.getByRole("heading", { name: "Book the room" }).waitFor();
    await click("‹ Committee");
    await page.getByRole("heading", { name: "Committee" }).waitFor();
    await click(t("everything.tasks"));
    assert.equal(await search.inputValue(), "club room");
    assert.deepEqual(await results(), ["room"]);
    fixture.studioStatus = "unavailable";
    fixture.studioTasks = [{ id: "room", slug: "meeting" }];
    fixture.revision++;
    await click(t("everything.reload"));
    await page.getByText(t("everything.partial")).waitFor();
    await page.getByText(t("everything.noMatches")).waitFor();
    assert.deepEqual(await results(), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    offline = true;
    await click(t("everything.reload"));
    await page.getByText(t("everything.stale")).waitFor();
    assert.equal(await search.inputValue(), "club room");
    offline = false;
    fixture.studioStatus = "synced";
    fixture.studioTasks = [];
    room.title = "Confirm the room";
    fixture.revision++;
    await click(t("everything.reload"));
    await page.locator('[data-open-task="room"]').filter({ hasText: room.title }).waitFor();
    assert.deepEqual(await results(), ["room"]);
    await click(t("everything.clear"));
    assert.equal(await search.inputValue(), "");
    await count(7);
    room.done = true;
    fixture.revision++;
    await page.clock.fastForward(POLL_MS + 100);
    await count(6);
    assert.equal(await page.locator('[data-open-task="room"]').count(), 0);
    room.done = false;
    fixture.revision++;
    await click(t("everything.reload"));
    await count(7);
    offline = true;
    await click(t("everything.reload"));
    await page.getByText(t("everything.stale")).waitFor();
    offline = false;
    await click(t("everything.reload"));
    await count(7);
    await click(t("everything.tree"));
    await page.getByRole("heading", { name: "Work", exact: true }).waitFor();
    await click(t("everything.tasks"));
    await search.fill(sentinel);
    await page.getByText(t("everything.noMatches")).waitFor();
    await page.clock.fastForward(POLL_MS + 100);
    await search.blur();
    await checkQuery();
    await page.reload();
    await click(t("view.everything"));
    await click(t("everything.tasks"));
    assert.equal(await search.inputValue(), "");
    await checkQuery();
    assert.deepEqual(errors, []);
    console.log(width, locale, "7 open / title and path / detail and return / partial and stale / recovery / clear / 6 / 7 / hierarchy / sentinel absent from localStorage, sessionStorage, page URL and intercepted requests / GET only");
    await page.close();
  }
} finally {
  await browser.close();
}
