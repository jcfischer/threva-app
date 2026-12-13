import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import type { PortfolioPlan, PortfolioPlanRequest } from "@the-metafactory/cortex/desk-api";
import type { PlanningView } from "@desk/planning";
import { weeklyDraft } from "../src/ui/portfolio/plan-editor";
import { catalog, snapshot, version } from "../test/fixtures/balance";
import { served, view } from "../test/fixtures/desk";
import { outlineFixture } from "../test/fixtures/outline";

const approved = { ...weeklyDraft("P1"), currency: "CHF" };
approved.periods[0].allocations[0].targetBps = 4000;
const usage = { humanMinutes: null, agentMinutes: null, attentionMinutes: null, costMinor: null, outcomes: null };
function assessment(plan: PortfolioPlan): PlanningView["actuals"] {
  const period = plan.periods[0];
  return {
    periods: [{ periodId: period.id, active: true, reviewDue: false, protectedTime: false, totals: usage }],
    rows: [{ periodId: period.id, projectId: "P1", targetBps: period.allocations[0].targetBps, actualBps: null, driftBps: null,
      driftAlert: null, used: usage, pressures: { humanMinutes: "unknown", agentMinutes: "unknown", attentionMinutes: "unknown", costMinor: "unknown" } }],
  };
}
const stored = { ...snapshot, approved, actuals: assessment(approved) };
const origin = "http://127.0.0.1:20939";
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, locale: "en" });
    const errors: string[] = [];
    const requests: PortfolioPlanRequest[] = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === origin && req.method() === "GET") {
        switch (url.pathname) {
          case "/": return route.fulfill({ path: "dist/ui/index.html" });
          case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
          case "/api/desk": return route.fulfill({ json: view() });
          case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
          case "/api/desk/my-day": return route.fulfill({ json: served(outlineFixture()) });
          case "/api/desk/wall/v1/catalog": return route.fulfill({ json: catalog });
          case "/api/desk/portfolio/plan": return route.fulfill({ json: stored });
          default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
            ? route.fulfill({ path: `dist/ui${url.pathname}` }) : route.fulfill({ status: 404 });
        }
      }
      if (req.url() === origin + "/api/desk/portfolio/plan" && req.method() === "POST") {
        const input = req.postDataJSON() as PortfolioPlanRequest;
        requests.push(input);
        if (input.action.kind === "compare" && !("approved" in input) && input.expectedVersion === version && req.headers()["x-request-id"]) {
          const scenario = input.action.plan;
          return route.fulfill({ json: { ...stored, scenario, comparison: assessment(scenario) } });
        }
      }
      errors.push(req.method() + " " + url.pathname);
      return route.abort();
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const enter = async () => {
      await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Portfolio" }).click();
      await button("Balance & planning").click();
      await button("Compare a variation").waitFor();
      await page.getByText("Completed 7").waitFor();
      await page.getByText("Target 40%", { exact: true }).waitFor();
    };
    await page.goto(origin);
    await enter();
    await button("Compare a variation").click();
    const target = page.getByLabel("Target (%)");
    for (const value of ["101", "50.001", "100.001", "-1", ""]) {
      await target.fill(value);
      await button("Preview changes").click();
      assert.equal(await target.getAttribute("aria-invalid"), "true");
      assert.equal(await page.getByRole("alert").innerText(), "Enter 0 to 100 with up to two decimal places.");
    }
    assert.equal(requests.length, 0);
    await target.fill("60");
    await button("Protect a time slot").click();
    await button("Preview changes").click();
    await page.getByText("Saved target 40%. This draft would set it to 60%.").waitFor();
    await page.getByText("Saved plan", { exact: true }).waitFor();
    await page.getByText("Scenario preview", { exact: true }).waitFor();
    assert.equal(await page.getByText("Actual Unknown", { exact: true }).count(), 2);
    assert.equal(await page.getByText("Target 40%", { exact: true }).count(), 1);
    assert.equal(await page.getByText("Target 60%", { exact: true }).count(), 1);
    assert.equal(await page.getByText(/Protected time ·/).count(), 1);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await button("Cancel").click();
    await button("Compare a variation").waitFor();
    assert.equal(await page.getByText("Target 60%", { exact: true }).count(), 0);
    await page.reload();
    await enter();
    assert.equal(await page.getByText(/Protected time ·/).count(), 0);
    const request = requests[0];
    assert.equal(requests.length, 1);
    assert(request.action.kind === "compare");
    assert.equal(request.action.plan.periods[0].allocations[0].targetBps, 6000);
    assert.equal(request.action.plan.periods[0].protected.length, 1);
    assert.deepEqual(errors, []);
    console.log(width, "40% saved, 60% preview, actual unknown, invalid percentages blocked, protected slot discarded, cancel and reload, only compare.");
    await page.close();
  }
} finally {
  await browser.close();
}
