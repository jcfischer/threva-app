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
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.17.0" } });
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
    const reloadOffline = async () => {
      offline = true;
      await click(t("everything.reload"));
      await page.getByText(t("everything.stale")).waitFor();
    };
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
    await page.getByText(t("everything.priorityMissing")).waitFor();
    room.title = "Book the room now";
    fixture.priority = {
      date: fixture.date, revision: fixture.revision, coverage: "complete",
      items: [{ id: "room", reason: "manual" }, { id: "late", reason: "due" }, { id: "due", reason: "due" }, { id: "tables", reason: "focus" }, { id: "plain", reason: "balance" }],
    };
    await click(t("everything.reload"));
    await page.locator('[data-open-task="room"]').filter({ hasText: room.title }).waitFor();
    assert.deepEqual(await results(), ["room", "late", "due", "tables", "plain", "list", "keys"]);
    await count(7);
    for (const [id, label] of [["room", "everything.priorityManual"], ["late", "everything.priorityDue"], ["tables", "everything.priorityFocus"], ["plain", "everything.priorityBalance"], ["keys", "everything.unranked"]] as const) {
      await page.locator(`[data-open-task="${id}"]`).getByText(t(label), { exact: true }).waitFor();
    }
    await search.fill("room");
    assert.deepEqual(await results(), ["room", "plain"]);
    const ranked = fixture.priority.items;
    fixture.priority.items = [{ id: "plain", reason: "manual" }, { id: "room", reason: "balance" }];
    await click(t("everything.reload"));
    await page.locator('[data-open-task="plain"]').getByText(t("everything.priorityManual"), { exact: true }).waitFor();
    assert.deepEqual(await results(), ["plain", "room"]);
    await click(t("everything.clear"));
    assert.deepEqual(await results(), ["plain", "room", "due", "late", "list", "tables", "keys"]);
    fixture.priority.items = ranked;
    await click(t("everything.reload"));
    await page.locator('[data-open-task="room"]').getByText(t("everything.priorityManual"), { exact: true }).waitFor();
    await search.fill("room");
    assert.deepEqual(await results(), ["room", "plain"]);
    await reloadOffline();
    await page.getByText(t("everything.priorityMissing")).waitFor();
    assert.deepEqual(await results(), ["plain", "room"]);
    offline = false;
    fixture.priority.coverage = "partial";
    room.title = "Book the room";
    await click(t("everything.reload"));
    await page.getByText(t("everything.priorityPartial")).waitFor();
    assert.deepEqual(await results(), ["room", "plain"]);
    await click(t("everything.outlineOrder"));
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
    assert.equal(await page.getByRole("button", { name: t("everything.outlineOrder"), exact: true }).getAttribute("aria-pressed"), "true");
    await click(t("everything.priority"));
    await page.getByText(t("everything.priorityManual"), { exact: true }).waitFor();
    assert.deepEqual(await results(), ["room"]);
    fixture.studioStatus = "unavailable";
    fixture.studioTasks = [{ id: "room", slug: "meeting" }];
    fixture.revision++;
    await click(t("everything.reload"));
    await page.getByText(t("everything.partial")).waitFor();
    await page.getByText(t("everything.priorityMissing")).waitFor();
    delete fixture.priority;
    await page.getByText(t("everything.noMatches")).waitFor();
    assert.deepEqual(await results(), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await reloadOffline();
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
    await reloadOffline();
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
    const delegated = page.getByRole("region", { name: t("footer.delegated"), exact: true });
    assert.equal(await delegated.count(), 0);
    room.title = "Book the room";
    fixture.handoffs = {
      plain: { state: "ready", line: "Aster has an answer." },
      room: { state: "working", line: "With Iris" },
      keys: { state: "failed", line: "Missing address" },
      absent: { state: "working", line: "Unknown task" },
    };
    await click(t("everything.reload"));
    await page.locator('[data-open-task="room"]').filter({ hasText: room.title }).waitFor();
    await count(7);
    assert.equal(await delegated.locator('[data-open-task="room"]').count(), 1);
    assert.equal(await delegated.locator("[data-open-task]").count(), 1);
    assert.match(await delegated.innerText(), /With Iris/);
    assert.match(await page.locator('[data-open-task="plain"]').innerText(), /Aster has an answer/);
    assert.match(await page.locator('[data-open-task="keys"]').innerText(), /Missing address/);
    await search.fill("room");
    assert.deepEqual(await results(), ["plain", "room"]);
    await delegated.getByRole("button").click();
    await page.getByRole("heading", { name: "Book the room" }).waitFor();
    await click("‹ Committee");
    await click(t("everything.tasks"));
    assert.equal(await search.inputValue(), "room");
    await reloadOffline();
    assert.match(await delegated.innerText(), /With Iris/);
    offline = false;
    fixture.handoffs = { room: { state: "ready", line: "Iris has an answer." } };
    await click(t("everything.reload"));
    await page.getByText("Iris has an answer.", { exact: true }).waitFor();
    assert.equal(await delegated.count(), 0);
    assert.deepEqual(await results(), ["plain", "room"]);
    assert.equal(await page.getByText("Aster has an answer.").count(), 0);
    delete fixture.handoffs;
    room.done = true;
    fixture.revision++;
    await click(t("everything.reload"));
    await page.getByText(tn("everything.matches", 1)).waitFor();
    assert.deepEqual(await results(), ["plain"]);
    assert.deepEqual(errors, []);
    console.log(width, locale, "Priority, reasons, unranked, Outline and return, stale, partial and mismatched revision");
    console.log(width, locale, "delegated group / ready and failed / duplicate titles / search and return / stale / keep open and done / GET only");
    console.log(width, locale, "7 open / title and path / detail and return / partial and stale / recovery / clear / 6 / 7 / hierarchy / sentinel absent from localStorage, sessionStorage, page URL and intercepted requests / GET only");
    await page.close();
  }
} finally {
  await browser.close();
}
