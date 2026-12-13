import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { calendarDesk, fixtureCalendar, fixtureVisit, markStale, sunday, visit } from "../test/fixtures/calendar";
import { served } from "../test/fixtures/desk";
import { row } from "../test/fixtures/outline";

const origin = "http://127.0.0.1:20935";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en", timezoneId: "America/Los_Angeles" });
    page.setDefaultTimeout(4500);
    let desk = calendarDesk();
    assert(desk.calendarAvailability);
    desk.calendarAvailability.sources.push({ kind: "unknown", id: "other", reasonPhrase: { code: "calendar.capability-unknown", params: { source: "other" } } });
    desk.today.push({ ...fixtureVisit(desk), source: "third", key: "third:one", title: "Lunch" });
    await page.clock.install({ time: new Date(desk.generatedAt) });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.context().route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.href === visit) return route.fulfill({ body: "Synthetic event" });
      if (url.origin === origin && url.pathname === "/api/desk/calendars" && request.method() === "PATCH") {
        assert.deepEqual(request.postDataJSON(), { source: "a", calendarId: "two", name: "Family", enabled: false });
        desk = calendarDesk(false);
        return route.fulfill({ json: { calendars: desk.calendars } });
      }
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
        case "/api/desk": return route.fulfill({ json: desk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/calendars": return route.fulfill({ json: { calendars: desk.calendars } });
        case "/api/desk/my-day": return route.fulfill({ json: served({ date: sunday, revision: 1, outline: row("root") }) });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const views = page.getByRole("group", { name: "View" });
    const day = page.locator(".timeline");
    const week = page.locator(`[data-week-date="${sunday}"]`);
    for (const surface of [day, week]) {
      if (surface === week) await views.getByRole("button", { name: "Week" }).click();
      if (surface === day) await page.locator(".day-brief").getByText("Source status").click();
      await page.getByText("Calendar capability unknown · other", { exact: true }).filter({ visible: true }).waitFor();
      await page.getByText(surface === day ? "Calendar coverage is missing or incomplete for third." : "No window reported · third", { exact: true }).filter({ visible: true }).waitFor();
      const event = surface.locator("details").filter({ hasText: "Visit" });
      await event.locator("summary").click();
      assert.match(await event.innerText(), /11:30 PM/);
      assert.match(await event.innerText(), /Family · a/);
      const popup = page.waitForEvent("popup");
      await event.getByRole("link").click();
      const tab = await popup;
      await tab.waitForURL(visit);
      await tab.close();
    }
    assert.equal(await page.locator(".calendar-gap:visible").count(), 2);
    assert.equal(await page.getByText("No events shown", { exact: true }).count(), 3);
    assert.equal(await page.getByText("Nothing booked", { exact: true }).count(), 0);
    assert.match(await page.locator('[data-week-date="2026-10-26"]').innerText(), /12:10 AM Moved/);
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("checkbox", { name: "Show Family (a)" }).click();
    await page.locator('input[aria-label="Show Family (a)"]:not(:checked)').waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.locator(".calendar-status:visible").filter({ hasText: "Off · Family (a)" }).waitFor();
    assert.doesNotMatch(await week.innerText(), /Visit/);
    assert.match(await week.innerText(), /Walk/);
    await views.getByRole("button", { name: "Day" }).click();
    assert.doesNotMatch(await day.innerText(), /Visit/);
    assert.match(await day.innerText(), /Walk/);
    desk = calendarDesk(true, true);
    await page.clock.fastForward(POLL_MS + 100);
    await page.locator(".day-brief").getByText("Calendar coverage is missing or incomplete for a.").waitFor();
    assert.match(await day.innerText(), /Visit/);
    desk = calendarDesk();
    markStale(desk, "b");
    const family = fixtureCalendar(desk, "b", "two");
    family.enabled = false;
    await page.clock.fastForward(POLL_MS + 100);
    await day.getByText("Off · Family (b)").waitFor();
    assert.doesNotMatch(await day.innerText(), /Out of date|No window reported|Walk/);
    family.enabled = true;
    await page.clock.fastForward(POLL_MS + 100);
    for (const surface of [day, week]) {
      if (surface === week) await views.getByRole("button", { name: "Week" }).click();
      await page.getByText(surface === day ? "Calendar data is out of date for b." : "Out of date · b", { exact: true }).filter({ visible: true }).waitFor();
      assert.match(await surface.locator("summary").filter({ hasText: "Visit" }).innerText(), /11:30 PM/);
      assert.match(await surface.innerText(), /Walk/);
    }
    assert.deepEqual(errors, []);
    console.log(`${width}px Day and Week links, local times, gaps, selector disable, disconnected refresh and stale recovery beside healthy Zurich meeting passed`);
    await page.close();
  }
} finally {
  await browser.close();
}
