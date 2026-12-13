import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { waitingDesk } from "../test/fixtures/waiting";
import { delegatedWork } from "../test/fixtures/delegated";

const origin = "http://127.0.0.1:20951";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const de = width === 390;
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: de ? "de" : "en" });
    page.setDefaultTimeout(4000);
    await page.clock.install();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    let desk = waitingDesk();
    let unavailable = false;
    let liveReads = 0;
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.15.0" } });
        case "/api/desk": return unavailable ? route.fulfill({ status: 503 }) : route.fulfill({ json: desk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/live-work":
          liveReads++;
          return route.fulfill({ json: delegatedWork });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const toggle = page.getByRole("button", { name: /0 agents working, 3 waiting/ });
    const list = page.getByRole("list", { name: de ? "Wartet auf dich" : "Waiting on you" });
    const dialog = page.getByRole("dialog");
    const checkWidth = async () => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); };
    const poll = () => page.clock.fastForward(POLL_MS + 100);
    await toggle.focus();
    await page.keyboard.press("Enter");
    await list.waitFor();
    assert.equal(await list.getByRole("button").count(), 3);
    assert.doesNotMatch(await list.innerText(), /Pick a color|Check layout/);
    await checkWidth();
    const failed = list.getByRole("button", { name: /The import failed/ });
    await failed.click();
    await dialog.getByText("The import failed.").waitFor();
    await checkWidth();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert(await failed.evaluate(node => document.activeElement === node));
    await list.getByRole("button", { name: /A ruling is needed/ }).click();
    await dialog.getByText("A ruling is needed.").waitFor();
    await dialog.getByRole("button", { name: de ? "Zurück zu den wartenden Karten" : "Back to waiting cards" }).click();
    await list.getByRole("button", { name: /export is blocked/ }).click();
    await dialog.getByRole("link").waitFor();
    desk.items = desk.items.slice(1);
    await poll();
    await dialog.waitFor({ state: "detached" });
    await page.getByText(de ? /Die Zahlen stimmen/ : /Counts differ/).waitFor();
    assert.equal(await list.getByRole("button").count(), 2);
    desk.items = [];
    await poll();
    await toggle.waitFor({ state: "detached" });
    await list.waitFor({ state: "detached" });
    await page.getByText(de ? /Die Zahlen stimmen/ : /Counts differ/).waitFor();
    await page.getByText("0 agents working, 3 waiting on you", { exact: true }).waitFor();
    desk = waitingDesk();
    await poll();
    await list.waitFor();
    await failed.click();
    await dialog.getByText("The import failed.").waitFor();
    desk = waitingDesk();
    desk.items[1] = { ...desk.items[1], freshness: "stale" };
    await poll();
    await list.getByText(de ? /veraltet/ : /out of date/).waitFor();
    assert.equal(await failed.count(), 0);
    desk = waitingDesk();
    await poll();
    await failed.waitFor();
    assert.equal(await dialog.count(), 0);
    unavailable = true;
    await poll();
    await list.waitFor({ state: "detached" });
    unavailable = false;
    desk = waitingDesk();
    assert(desk.agents);
    desk.agents.working.push({ title: "Write summary", note: "Draft", since: desk.generatedAt });
    await poll();
    await list.waitFor();
    await page.getByRole("button", { name: de ? "Delegiertes zeigen" : "Show delegated", exact: true }).click();
    await page.getByRole("complementary").getByText("Write summary", { exact: true }).waitFor();
    await checkWidth();
    assert.equal(liveReads, 0);
    assert.deepEqual(errors, []);
    console.log(`${width}px opened all three cards, preserved keyboard return, partial and stale warnings, removal and recovery, active list and no writes`);
    await page.close();
  }
} finally {
  await browser.close();
}
