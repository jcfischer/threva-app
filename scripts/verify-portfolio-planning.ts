import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import type { Catalog } from "@desk/portfolio";
import type { PlanningView } from "@desk/planning";
import type { PortfolioPlanRequest } from "@the-metafactory/cortex/desk-api";

const version = "c".repeat(64);
const catalog: Catalog = {
  version, revision: 0, coverage: { goals: "ready", projects: "ready", missions: "ready" },
  links: [], assignments: [], history: [], publications: [], memberships: [], records: [],
  portfolio: { status: "ready", editor: { revision: version },
    projects: [{ id: "P1", title: "Library", parent: null, contributesTo: [], effectiveGoals: [], lifecycle: "active", addGoals: [], excludeGoals: [] }],
    discovery: { version, sources: [], rules: [], overrides: [], inbox: [], decisions: [] }, work: null },
};
const snapshot: PlanningView = {
  version, approved: null, actuals: null, scenario: null, comparison: null, approvals: [], handoff: null, enforcement: false,
  balance: [{ areaId: "area:study", areaTitle: "Learning", actualShare: 0.3, targetShare: 0.4, completions: 7 }],
};
const built = await Bun.build({ entrypoints: ["scripts/portfolio-planning-fixture.tsx"], target: "browser" });
assert(built.success);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 860 }, locale: "en" });
  page.setDefaultTimeout(5000);
  const origin = "http://127.0.0.1:20090";
  const unexpected: string[] = [];
  let compares = 0;
  let invalid = false;
  let savedFixture: PlanningView | undefined;
  let showSaved = false;
  page.on("pageerror", error => unexpected.push(error.message));
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin && !url.search) {
      if (req.method() === "GET") {
        switch (url.pathname) {
          case "/": return route.fulfill({ contentType: "text/html", body: '<!doctype html><link rel="stylesheet" href="/style"><body><script type="module" src="/app"></script>' });
          case "/style": return route.fulfill({ contentType: "text/css", body: await Bun.file("src/ui/styles.css").text() });
          case "/app": return route.fulfill({ contentType: "text/javascript", body: await built.outputs[0].text() });
          case "/api/desk/wall/v1/catalog": return route.fulfill({ json: catalog });
          case "/api/desk/portfolio/plan": return route.fulfill({ json: invalid ? { ...snapshot, enforcement: true } : showSaved ? savedFixture : snapshot });
        }
      }
      if (req.method() === "POST" && url.pathname === "/api/desk/portfolio/plan") {
        const input = req.postDataJSON() as PortfolioPlanRequest;
        if (input.action.kind === "compare" && !("approved" in input) && input.expectedVersion === version && req.headers()["x-request-id"]) {
          compares++;
          const scenario = input.action.plan;
          const period = scenario.periods[0];
          assert.equal(period.horizon, "weekly");
          assert.equal(period.protected.length, 1);
          assert.equal(period.allocations[0].targetBps, 6000);
          const used = { humanMinutes: 20, agentMinutes: null, attentionMinutes: null, costMinor: null, outcomes: null };
          const preview: PlanningView = { ...snapshot, scenario, comparison: {
            periods: [{ periodId: period.id, active: true, reviewDue: false, protectedTime: false, totals: used }],
            rows: [{ periodId: period.id, projectId: "P1", actualBps: 10000, targetBps: 6000, driftBps: 4000, driftAlert: true, used,
              pressures: { humanMinutes: "hard", agentMinutes: "unknown", costMinor: "unknown", attentionMinutes: "unknown" } }],
          } };
          const limit = { used: null, soft: 15, hard: 30 };
          const approvalId = crypto.randomUUID();
          const startAt = Date.now();
          const endAt = startAt + 60000;
          savedFixture = { ...snapshot, approved: scenario, actuals: preview.comparison,
            approvals: [{ kind: "approve", requestId: approvalId, subject: scenario.policyId, at: startAt }],
            handoff: { version: 1, observedAt: startAt, expiresAt: endAt, currency: "CHF",
              entries: [{ startAt, endAt, priority: true, approvalId, workIds: [version], preview: {
                version: 1, policyId: scenario.policyId, periodId: period.id, projectId: "P1",
                targetBps: 6000, actualBps: 10000, measure: "humanMinutes", protectedTime: false,
                budgets: { humanMinutes: { ...limit, used: 20 }, agentMinutes: limit, attentionMinutes: limit, costMinor: limit },
              } }] } };
          return route.fulfill({ json: preview });
        }
      }
    }
    unexpected.push(req.method() + " " + url.pathname);
    return route.abort();
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.clock.install();
  await page.goto(origin);
  await button("Balance & planning").click();
  await button("Draft a weekly plan").click();
  await page.getByLabel("Currency code").fill("CHF");
  const target = page.getByLabel("Target (%)");
  await target.fill("101");
  await button("Preview changes").click();
  assert.equal(compares, 0);
  await target.fill("60");
  await button("Protect a time slot").click();
  await button("Preview changes").click();
  await page.getByText("Outside tolerance").waitFor();
  assert.equal(compares, 1);
  const preview = await page.locator(".portfolio-planning").innerText();
  for (const expected of ["Completed 7", "Protected time", "Unknown", "Drift 40%", "Target 60%"]) assert(preview.includes(expected), preview);
  await button("Approve private plan").click();
  assert.equal(unexpected.length, 0);
  if (process.argv[2]) await page.screenshot({ path: process.argv[2], fullPage: true });
  await page.setViewportSize({ width: 375, height: 790 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await button("Cancel").click();
  await button("Draft a weekly plan").waitFor();
  await page.reload();
  await button("Balance & planning").click();
  await page.getByText("Completed 7").waitFor();
  await page.getByText("No plan approved yet.").waitFor();
  showSaved = true;
  assert(savedFixture?.handoff);
  const current = savedFixture.handoff;
  const future = structuredClone(current);
  future.observedAt = future.entries[0].startAt = current.expiresAt;
  future.expiresAt = future.entries[0].endAt = current.expiresAt + 60000;
  savedFixture.handoff = future;
  await page.reload();
  await button("Balance & planning").click();
  await page.getByText("How Ranger uses a plan").click();
  await page.getByText("No current Ranger handoff.").waitFor();
  savedFixture.handoff = current;
  await page.reload();
  await button("Balance & planning").click();
  await page.getByText("How Ranger uses a plan").click();
  await page.getByText(/Your time \(min\) · Sets priority/).waitFor();
  await page.clock.fastForward(61000);
  await page.getByText("No current Ranger handoff.").waitFor();
  assert.equal(await page.getByText(/Sets priority/).count(), 0);
  assert(catalog.portfolio);
  const projects = catalog.portfolio.projects;
  projects.push({ ...projects[0], id: "P2", title: "Tea" });
  projects[0].lifecycle = "archived";
  await page.reload();
  await button("Balance & planning").click();
  await page.getByText("How Ranger uses a plan").click();
  await page.getByText("No current Ranger handoff.").waitFor();
  await button("Compare a variation").click();
  const selector = page.locator(".plan-record select").first();
  assert.equal(await selector.inputValue(), "P1");
  assert.equal(await selector.locator("option:checked").getAttribute("disabled"), "");
  current.entries[0].preview.measure = "agentMinutes";
  await page.reload();
  await button("Balance & planning").click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.getByText(/Sets priority/).count(), 0);
  invalid = true;
  await page.reload();
  await button("Balance & planning").click();
  await page.getByRole("alert").waitFor();
  assert.equal(await button("Draft a weekly plan").count(), 0);
  assert.equal(compares, 1);
  assert.deepEqual(unexpected, []);
  console.log("Planning verified in Chromium. One weekly comparison, protected slot, unchanged seven completions, cancel, reload, invalid target and invalid API response. No approval or dispatch.");
} finally {
  await browser.close();
}
