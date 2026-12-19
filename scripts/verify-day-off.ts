import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { date, sunday } from "../test/fixtures/day-off";
import { item, served } from "../test/fixtures/desk";
import { blockers } from "../test/fixtures/blocked";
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
    const brief = page.locator(".day-brief");
    await brief.getByText("Book tickets", { exact: true }).waitFor();
    await brief.getByText("Source status").click();
    await brief.getByText("Couldn’t refresh sample.").waitFor();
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
    desk = sunday("started");
    assert(desk.dayOff);
    desk.items.unshift(item({ key: "draft", kind: "mail-handoff", title: "Routine draft", attention: "action",
      handoff: { id: "h", line: "Ready", state: "ready", since: desk.generatedAt } }));
    desk.dayOff.primary = [...desk.dayOff.primary.filter(row => row.reason === "personal"), { kind: "item", key: "draft", reason: "unclassified" }];
    desk.sources = Array.from({ length: 2 }, () => ({ id: "helper", ok: false, error: "private diagnostic" }));
    desk.today = [{ key: "family", kind: "all-day", title: "Family outing", at: desk.generatedAt - 36000000 }];
    desk.calendarAvailability = { events: [], sources: [
      { id: "list", kind: "attention" },
      { id: "unclassified", kind: "unknown", reasonPhrase: { code: "calendar.capability-unknown", params: { source: "unclassified" } } },
      { id: "events", kind: "calendar", calendars: ["home"], provenance: "fixture", from: desk.generatedAt - 86400000, to: desk.generatedAt + 86400000, readAt: desk.generatedAt },
    ] };
    await page.clock.fastForward(POLL_MS + 100);
    await brief.getByText("Visit family", { exact: true }).waitFor();
    assert.match(await brief.innerText(), /all day.*Family outing/);
    assert.doesNotMatch(await brief.innerText(), /Routine draft|Calendar coverage/);
    const status = brief.locator("details").filter({ hasText: "Source status" });
    if (await status.evaluate(el => el.hasAttribute("open"))) await status.locator("summary").click();
    assert.doesNotMatch(await page.locator("body").innerText(), /helper|Calendar capability unknown|Coverage incomplete/);
    await status.locator("summary").click();
    assert.equal((await page.locator("body").innerText()).match(/helper/g)?.length, 1);
    assert.doesNotMatch(await page.locator("body").innerText(), /private diagnostic/);
    await status.locator("summary").click();
    desk.calendarAvailability.sources[2] = { id: "events", kind: "unknown", reasonPhrase: { code: "calendar.read-failed", params: { source: "events" } } };
    desk.sources.push({ id: "events", ok: false });
    await page.clock.fastForward(POLL_MS + 100);
    await brief.getByText("Calendar coverage is missing or incomplete for events.").waitFor();
    assert.equal((await page.locator("body").innerText()).match(/\bevents\b/g)?.length, 1);
    await checkWidth();
    for (const phase of ["proposed", "started"] as const) {
      desk = sunday(phase);
      assert(desk.myDay && desk.dayOff);
      const routine = desk.dayOff.setAside[0];
      assert(routine.kind === "task");
      routine.inPlan = true;
      desk.myDay.items = [...desk.myDay.items, { task: { id: routine.id, title: routine.title }, areaTitle: "Work" }];
      desk.items.push(blockers.setup, { ...blockers.setup, key: "another", title: "Restore workspace", urgency: "now" });
      await page.clock.fastForward(POLL_MS + 100);
      await page.locator(".timeline").getByText("Set aside in Day", { exact: false }).waitFor();
      if (phase === "proposed") await card.getByText("Set aside in Day", { exact: false }).waitFor();
      await checkWidth();
      delete desk.dayOff;
      await page.clock.fastForward(POLL_MS + 100);
      await section.waitFor({ state: "detached" });
      await page.locator(".cards summary").filter({ hasText: "Day-off settings" }).click();
      await page.getByText(/No day-off order/).waitFor();
    }
    await page.locator("aside.rail button").filter({ hasText: "Development" }).click();
    const reports = page.getByRole("region", { name: "Blockers from ranger" });
    await reports.getByText("Restore workspace", { exact: true }).waitFor();
    await reports.getByText(blockers.setup.title, { exact: true }).waitFor();
    await checkWidth();
    assert.deepEqual(errors, []);
    console.log(`${width}px proposed and started, all 24 references, source warning, direct inspection, separate expansion and Show all refreshes, Focus reset, normal queue, personal lead over draft, source details, outage and no writes`);
    await page.close();
  }
} finally {
  await browser.close();
}
