import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import type { AttentionRequest } from "../src/ui/api/attention";
import { date, sunday } from "../test/fixtures/day-off";
import { served } from "../test/fixtures/desk";

import { row } from "../test/fixtures/outline";

const origin = "http://127.0.0.1:20948";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en", timezoneId: "America/Los_Angeles" });
    page.setDefaultTimeout(4000);
    const desk = sunday("proposed");
    desk.generatedAt = Date.parse(date + "T07:00:00Z");
    await page.clock.install({ time: new Date(desk.generatedAt) });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const calls: { body: AttentionRequest; id: string }[] = [];
    let confirm = 409;
    let version = "";
    await page.routeWebSocket("**/*", socket => socket.close());
    await page.context().route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && url.pathname === "/api/desk/attention" && request.method() === "POST") {
        const body = request.postDataJSON() as AttentionRequest;
        calls.push({ body, id: request.headers()["x-request-id"] });
        const frame = {
          phase: body.phase, until: body.until, timeZone: "Europe/Zurich",
          held: [{ key: "prompt-0", reason: body.phase }], commitments: ["Appointment"],
          shares: [{ title: "Family", weight: 40 }], gaps: ["Calendar B"],
        };
        if (body.version === undefined) version = crypto.randomUUID();
        else {
          assert.equal(body.version, version);
          if (confirm !== 200) return route.fulfill({ status: confirm, json: {} });
          desk.attention = frame;
        }
        return route.fulfill({ json: { frame, version, confirmed: !!body.version } });
      }
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push(request.method() + url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.24.0" } });
        case "/api/desk": return route.fulfill({ json: desk });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/my-day": return route.fulfill({ json: served({ date, revision: 1, outline: row("root") }) });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: "dist/ui" + url.pathname })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const bar = page.locator(".bar1");
    const input = bar.getByRole("textbox");
    const apply = bar.getByRole("button", { name: "Confirm focus" });
    await page.locator(".daygrid").waitFor();
    await input.fill("Focus on personal time");
    await input.press("Enter");
    await bar.getByText(/Which focus/).waitFor();
    assert.equal(calls.length, 0);
    await input.fill("Focus on personal time until 11:00");
    await input.press("Enter");
    await bar.getByText("Personal time until 11:00 (Europe/Zurich)").waitFor();
    await bar.locator("summary").click();
    await bar.getByText(/Question 0 · Routine during personal time/).waitFor();
    await bar.getByText(/Family 40/).waitFor();
    await bar.getByText(/Calendar B/).waitFor();
    await bar.getByRole("button", { name: "Cancel" }).click();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, { phase: "personal", until: Date.parse(date + "T10:00:00Z") });
    await input.fill("Focus on work until 18:30");
    await input.press("Enter");
    await apply.click();
    await bar.getByText(/expired or changed/).waitFor();
    confirm = 403;
    await input.press("Enter");
    await apply.click();
    await bar.getByText(/permission/).waitFor();
    const retryStart = calls.length;
    confirm = 503;
    await input.press("Enter");
    await apply.click();
    await bar.getByText(/Could not verify/).waitFor();
    confirm = 200;
    await apply.click();
    const active = page.getByText("Work until 18:30 (Europe/Zurich)");
    await bar.locator(".card").waitFor({ state: "detached" });
    await active.waitFor();
    const independent = calls.slice(0, -1);
    assert.equal(new Set(independent.map(call => call.id)).size, independent.length);
    const attempts = calls.slice(retryStart);
    assert.equal(attempts.length, 3);
    assert.notEqual(attempts[0].id, attempts[1].id);
    assert.deepEqual(attempts[1], attempts[2]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.clock.fastForward("10:31:00");
    await active.waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
    console.log(`${width}px personal preview, held reason, ambiguity, cancellation, stale, denial, retry and expiry passed`);
    await page.close();
  }
} finally { await browser.close(); }
