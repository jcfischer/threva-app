import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { item, view } from "../test/fixtures/desk";
import { POLL_MS } from "../src/ui/queue/use-desk";

const origin = "http://127.0.0.1:20931";
const browser = await chromium.launch();
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en" });
    page.setDefaultTimeout(4000);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install();
    const home = "mail-home";
    const office = "office-mail";
    const fresh = item({ kind: "mail", key: "mail:h", source: home, title: "Current letter", detail: { summary: "Preview", links: [{ kind: "mail", url: "message:original" }] }, freshness: "fresh" });
    const cached = item({ kind: "mail", key: "mail:o", source: office, title: "Private letter", freshness: "stale" });
    const good = (id: string) => ({ id, ok: true });
    const bad = (id: string) => ({ id, ok: false, error: "private-stderr" });
    const healthy = [good(home), good(office)];
    const failed = [bad(home), bad(office)];
    const snapshot = (sources: ReturnType<typeof good>[], items: typeof fresh[] = []) => {
      const unavailable = sources.filter(s => !s.ok).map(s => s.id);
      return view({ sources, items, mailRound: {
        id: items.length ? "letters" : null, revision: 1, due: true, waiting: 0,
        nextScheduledAt: "2026-11-13T12:30:00Z", groups: [],
        mails: items.map(({ key, title }) => ({ key, subject: title, from: "Example" })),
        unavailable: { mail: unavailable, calendar: unavailable },
      } });
    };
    let desk = snapshot(healthy);
    let loads = 0;
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/":
          loads++;
          return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
        case "/api/desk": return route.fulfill({ json: desk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const clear = page.getByText("The inbox is clear.");
    const notice = page.locator(".mail-warning");
    const inbox = page.locator(".slot").filter({ has: page.getByText("Inbox", { exact: true }) });
    await clear.waitFor();
    const refresh = async (next: typeof desk, text: string) => {
      desk = next;
      await page.clock.fastForward(POLL_MS + 100);
      await page.getByText(text).first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.equal(await page.getByText("private-stderr").count(), 0);
    };
    await refresh(snapshot(failed), "Could not refresh mail-home");
    assert.equal(await clear.count(), 0);
    assert.equal(await page.getByText("Nothing needs you right now.").count(), 0);
    await refresh(snapshot([good(home), bad(office)], [fresh, cached]), "Current letter");
    assert.match(await notice.innerText(), /office-mail.*Showing saved mail/);
    assert.doesNotMatch(await notice.innerText(), /mail-home|letter/);
    await inbox.getByText("Incomplete · 2 open mails · 0 groups to let go", { exact: true }).waitFor();
    const original = page.getByRole("link", { name: "Open in Mail", exact: true });
    assert.equal(await original.getAttribute("href"), "message:original");
    const snooze = page.getByRole("button", { name: "Snooze", exact: true });
    await snooze.click();
    await page.getByRole("button", { name: "Tomorrow", exact: true }).waitFor();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await snooze.getAttribute("aria-expanded"), "false");
    await refresh(snapshot(failed, [cached]), "Saved copy · office-mail");
    assert.equal(await clear.count(), 0);
    await refresh(snapshot(healthy), "The inbox is clear.");
    assert.equal(await notice.count(), 0);
    await refresh(snapshot(healthy, [fresh]), "Current letter");
    assert.equal(await notice.count(), 0);
    await refresh(view({ sources: [bad(office)] }), "Status unknown");
    await page.locator(".day-brief").getByText("Source status").click();
    await page.getByText("Couldn’t refresh office-mail.").waitFor();
    assert.equal(await notice.count(), 0);
    assert.equal(await clear.count(), 0);
    const calendarOnly = snapshot([bad(office)]);
    assert(calendarOnly.mailRound);
    calendarOnly.mailRound.unavailable.mail = [];
    await refresh(calendarOnly, "The inbox is clear.");
    assert.equal(await notice.count(), 0);
    const shared = snapshot([bad(home)], [fresh]);
    assert(shared.mailRound);
    shared.mailRound.unavailable.mail = [];
    await refresh(shared, "Current letter");
    assert.equal(await notice.count(), 0);
    await inbox.getByText("1 open mail · 0 groups to let go", { exact: true }).waitFor();
    await page.locator(".day-brief").getByText("Calendar coverage is missing or incomplete for mail-home.").waitFor();
    assert(await page.getByRole("button", { name: "Snooze", exact: true }).isEnabled());
    assert.equal(loads, 1);
    assert.deepEqual(errors, []);
    console.log(`Day at ${width}px passed nine mail states without a reload.`);
    await page.close();
  }
} finally {
  await browser.close();
}
