import type { WallCatalog } from "@the-metafactory/cortex/desk-api";
import type { WallSnapshot } from "@desk/wall";
import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { deskApiServes } from "./deploy-local-lib";
import { api, checkShared, checkStorage, checkWaits, cleanSample, displayRequest, review, sampleCriterion, selections, withSample } from "./wall-sample";

async function checkReview(admin: Page, screen: Page) {
  const panel = admin.locator(".portfolio");
  async function catalog(action: string) {
    const result = admin.waitForResponse(r => r.url().endsWith(api + "catalog"));
    await panel.getByRole("button", { name: action, exact: true }).click();
    const response = await result;
    assert.equal(response.status(), 200);
    assert(deskApiServes(response.headers()["x-desk-api-version"] ?? "", "2.7.0"));
    assert.equal(response.request().headers()["x-desk-wall-reviews"], "1");
    return await response.json() as WallCatalog;
  }
  const data = await catalog("Open portfolio");
  const id = data.records.find(row => row.kind === "goal")?.id;
  assert(id);
  const pending = data.reviewSchedules?.find(row => row.id === id);
  assert(pending?.overdue && pending.once && pending.once === pending.nextReview);
  await panel.locator("select[name=record]").selectOption(id);
  await panel.getByText("Review schedule", { exact: true }).press("Enter");
  await panel.getByText("Current schedule · Monthly · Overdue · Due date (UTC) " + pending.once).waitFor();
  const goal = screen.locator("[data-panel=goals]");
  await goal.locator('time[datetime="' + pending.once + '"]').waitFor();
  const update = await catalog("Record completed review now");
  const reviewed = update.reviewSchedules?.find(row => row.id === id);
  assert(reviewed?.lastReview && reviewed.nextReview && !reviewed.overdue && !reviewed.once);
  await goal.locator('time[datetime="' + reviewed.nextReview + '"]').waitFor();
  assert(!(await goal.innerText()).includes("Review overdue"));
  assert.equal(await panel.locator("input[name=once]").inputValue(), "");
}

const browser = await chromium.launch();

async function editor(page: Page, code: () => Promise<string>, strategic = false) {
  if (!strategic) {
    await page.locator(".about-toggle").press("Enter");
    await page.getByText("Settings", { exact: true }).press("Enter");
    await page.getByText("Manage displays").press("Enter");
  }
  await page.locator("[data-layout=room]").press("Enter");
  const panel = page.locator(".layout-editor");
  async function submit() {
    await panel.locator("input[type=password]").fill(await code());
    await panel.locator("form .pri").click();
  }
  await submit();
  await panel.locator(".layout-canvas").waitFor();
  const action = (name: string) => panel.getByText(name, { exact: true }).press("Enter");
  if (!strategic) {
    const width = panel.locator("[data-width]");
    await width.press("ArrowDown");
    assert.equal(await width.inputValue(), "3");
    await panel.locator("input[aria-invalid]").fill("Morning sample");
    await action("Duplicate");
    await action("Make active");
  }
  await panel.locator("select").nth(1).selectOption(strategic ? "strategic" : "overview");
  await action("Reset to preset");
  await submit();
  await panel.getByText("Layouts saved.").waitFor();
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
}

function state(screen: Page, name: string) {
  return screen.locator("#status[data-state=" + name + "]").waitFor();
}

async function checkDisplayViews(screen: Page, challenge: string) {
  const goal = screen.locator("[data-panel=goals]");
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    await screen.setViewportSize({ width, height });
    const mode = screen.locator(".portfolio-tools select");
    for (const view of ["panels", "hierarchy", "graph"]) {
      await mode.selectOption(view);
      if (view !== "panels") await screen.locator(".portfolio-node").first().waitFor();
      if (view === "hierarchy") await screen.locator(".portfolio-view header button[aria-pressed]").press("Space");
      if (view === "graph") assert(await screen.locator("svg path[stroke-dasharray]").count());
      assert(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));
      await shot(screen, view);
    }
    await mode.press("Escape");
    await goal.locator(".portfolio-title").press("Enter");
    assert(!((await screen.locator(".wall-grid").innerText()).includes("Field study")));
    const sessions = screen.locator(".portfolio-sessions");
    assert.equal(await sessions.locator("summary").count(), 3);
    assert(!(await sessions.innerText()).includes("Survey design"));
    await mode.press("Escape");
    await screen.getByRole("button", { name: "Fullscreen", exact: true }).press("Enter");
    await screen.getByText("Exit fullscreen").waitFor();
    await goal.locator("summary").press("Enter");
    await screen.keyboard.press("p");
    await screen.locator(".wall-curtain").waitFor();
    await cleared(screen, challenge);
    const read = screen.waitForResponse(res => res.url().includes(api + "snapshot"));
    await screen.keyboard.press("Enter");
    assert.equal((await read).status(), 200);
    await state(screen, "ready");
    assert.equal(await screen.locator("details[open]").count(), 0);
    await screen.getByText("Exit fullscreen").press("Enter");
    console.log(width, "views, keyboard, fullscreen, hide and reveal passed");
  }
}

async function checkFilters(screen: Page) {
  async function select(index: number, key: string, value: string) {
    const response = screen.waitForResponse(r => new URL(r.url()).searchParams.get(key) === value);
    await screen.locator(".strategy-filters select").nth(index).selectOption(value);
    assert.equal((await response).status(), 200);
    await state(screen, "ready");
  }
  for (const view of selections.view) {
    await select(0, "view", view);
    if (view === "current") {
      for (const horizon of selections.horizon) await select(1, "horizon", horizon);
    }
    if (view === "exceptions") {
      for (const severity of selections.severity) await select(1, "severity", severity);
    }
  }
  for (const comparison of selections.comparison) await select(1, "comparison", comparison);
  const filters = screen.locator(".strategy-filters select");
  assert.equal(await filters.first().inputValue(), "portfolio");
  assert.equal(await filters.last().inputValue(), "baseline");
}

async function checkRecovery(screen: Page, challenge: string, home: string, restart: () => Promise<unknown>) {
  const goal = screen.locator("[data-panel=goals]");
  await rename(join(home, "catalog"), join(home, "offline"));
  await screen.reload();
  await goal.locator(".strategy-heading").getByText("Unavailable", { exact: true }).waitFor();
  assert.match(await screen.locator(".wall-grid").innerText(), /Field study/);
  await rename(join(home, "offline"), join(home, "catalog"));
  await screen.reload();
  await goal.locator("summary").waitFor();
  console.log("Scopes, comparisons, outage and recovery passed");

  await restart();
  await state(screen, "unavailable");
  await cleared(screen, challenge);
  await goal.locator("summary").waitFor({ timeout: 30000 });
  await goal.locator("summary").press("Enter");
}

try {
  await withSample(async (command, home) => {
    const { day, origin } = await command();
    const viewport = { width: 1280, height: 720 };
    const owner = await browser.newPage({ viewport });
    owner.setDefaultTimeout(10000);
    await owner.goto(day);
    const draft = owner.locator(".bar1 input");
    await draft.fill("Synthetic unsent draft");
    const context = owner.context();
    const traces: string[] = [];
    let errors = 0;
    context.on("weberror", () => { errors++; });
    context.on("console", message => {
      if (message.page() !== owner) traces.push(message.text());
    });
    context.on("request", request => {
      if (!request.isNavigationRequest() && request.frame().page() === owner) return;
      if (!displayRequest(origin, request.url(), request.method())) errors++;
      traces.push(request.url());
    });
    context.on("page", page => {
      page.on("websocket", ws => {
        traces.push(ws.url());
        if (!displayRequest(origin, ws.url().replace("ws:", "http:"), "GET")) errors++;
        ws.on("framereceived", event => { if (event.payload !== "changed") errors++; });
        ws.on("framesent", () => { errors++; });
      });
    });
    const publicRead = context.waitForEvent("response", r => r.url() === origin + api + "snapshot");
    const popup = owner.waitForEvent("popup");
    await owner.locator("a.open-wall").press("Enter");
    const screen = await popup;
    screen.setDefaultTimeout(20000);
    await screen.waitForLoadState();
    assert.equal(screen.url(), origin + "/");
    await state(screen, "ready");
    async function manage(body: unknown) {
      const current = await command();
      return fetch(current.day + api + "displays", {
        method: "POST", headers: { ...current.headers, "X-Request-Id": crypto.randomUUID(), "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
    }
    checkShared(await (await publicRead).json() as WallSnapshot, "public");
    assert(traces.includes(origin + "/"));
    assert(traces.includes(origin + api + "capabilities"));
    assert(traces.some(url => url.startsWith("ws:") && url.endsWith(api + "changes")));
    const result = await manage({ op: "register", displayId: "room", name: "Studio", audience: "personal", ceiling: "personal" });
    assert.equal(result.status, 200);
    const { challenge } = await result.json() as { challenge: string };
    await cleared(screen, challenge, true);
    await screen.locator(".wall-pair summary").press("Enter");
    await screen.locator(".wall-pair input").fill(challenge);
    const personalRead = screen.waitForResponse(r => r.url() === origin + api + "snapshot");
    await screen.locator(".wall-pair button").press("Enter");
    const personal = await (await personalRead).json() as WallSnapshot;
    await checkStorage(screen, challenge);
    assert.equal(personal.audience, "personal");
    assert.doesNotMatch(JSON.stringify(personal), /"reviewSchedules"|"once"/);
    checkWaits(personal.operational.needsYou);
    await screen.locator(".wall-live").waitFor();
    assert.equal(await screen.locator(".wall-slot").count(), 4);
    const admin = await browser.newPage({ viewport });
    admin.setDefaultTimeout(15000);
    await admin.goto(day);
    await editor(admin, async () => Object.values((await command()).headers)[0]);

    await screen.locator(".strategy-reading").first().waitFor();
    const goal = screen.locator("[data-panel=goals]");
    for (const label of ["On track", "Fresh", "Worsening +2 min", "Stale", "Last reading", "3.125 min", "Never measured",
      "Unavailable", "Rule and assessment disagree", "Review overdue", "Above 10 min"]) {
      assert((await goal.innerText()).includes(label), label);
    }
    assert.equal(await goal.locator("a").count(), 0);
    assert.equal(await screen.locator(".wall-attention li").count(), 2);
    assert.match(await screen.locator(".wall-live").innerText(), /Dormant.*Survey design/);
    await screen.locator(".live-others summary").first().press("Enter");
    await screen.locator(".live-criteria-toggle").first().press("Enter");
    await screen.getByText(sampleCriterion.evidence.summary, { exact: true }).waitFor();
    const evidence = screen.locator(".wall-link").first();
    assert.equal(await evidence.getAttribute("href"), review);
    assert.equal(await evidence.getAttribute("target"), "_blank");
    assert.equal(await evidence.getAttribute("rel"), "noopener noreferrer");
    await screen.locator(".live-others summary").first().press("Enter");
    console.log("Personal, layout, exact waits, dormant, review and readings passed");

    assert.equal(await screen.locator(".wall-slot").count(), 8);
    await shot(screen, "overview");
    await editor(admin, async () => Object.values((await command()).headers)[0], true);

    await screen.locator(".wall-live").waitFor({ state: "detached" });
    await state(screen, "ready");
    await checkDisplayViews(screen, challenge);
    await checkFilters(screen);
    await checkReview(admin, screen);
    await admin.close();
    console.log("Effective review and cleared one-off passed");
    await checkRecovery(screen, challenge, home, () => command("restart"));
    const resume = Promise.withResolvers<boolean>();
    await screen.route("**/v1/capabilities", async route => {
      await resume.promise;
      await route.continue();
    }, { times: 1 });
    assert.equal((await manage({ op: "setAudience", displayId: "room", audience: "office" })).status, 200);
    const office = screen.waitForResponse(r => r.url().includes(api + "snapshot"));
    try {
      await state(screen, "denied");
      await cleared(screen, challenge);
    } finally {
      resume.resolve(true);
    }
    checkShared(await (await office).json() as WallSnapshot, "office");
    await screen.getByText("Reading hidden").waitFor();
    await cleared(screen, challenge, true);
    await shot(screen, "office");
    assert.equal((await manage({ op: "revoke", displayId: "room" })).status, 200);
    await state(screen, "denied");
    await cleared(screen, challenge);
    assert.equal(await draft.inputValue(), "Synthetic unsent draft");
    for (const trace of traces) cleanSample(trace, challenge);
    assert.equal(errors, 0);
    console.log("Restart, downgrade, masking, revocation, unchanged Day draft passed");
    await cold(origin);
    console.log("Cold start, missing capability, blocked storage passed", browser.version());
  });
} finally {
  await browser.close();
}

async function shot(page: Page, view: string) {
  const size = page.viewportSize();
  assert(size);
  const { width, height } = size;
  await page.screenshot({ path: join(process.argv[2] ?? ".verify/strategic", view + "-" + String(width) + "x" + String(height) + ".png") });
}

async function cleared(page: Page, challenge: string, shared = false) {
  if (!shared) assert.equal(await page.locator(".wall-grid").count(), 0);
  cleanSample(await page.content(), challenge);
  cleanSample(await page.locator("body").ariaSnapshot(), challenge);
  await checkStorage(page, challenge);
}

async function cold(origin: string) {
  const page = await browser.newPage();
  const reads: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) reads.push(url.pathname);
  });
  page.on("websocket", () => reads.push("socket"));
  await page.route("**/v1/capabilities", route => route.fulfill({ status: 404 }));
  await page.goto(origin);
  await page.locator("#status[data-state=upgrade]").waitFor();
  assert.deepEqual(reads, [api + "capabilities"]);
  await page.unroute("**/v1/capabilities");
  await page.addInitScript(() => {
    for (const key of ["localStorage", "sessionStorage"]) Object.defineProperty(window, key, {
      get() { throw new DOMException("Disabled", "SecurityError"); },
    });
  });
  await page.reload();
  await page.locator(".wall-curtain").waitFor();
  assert.equal(reads.length, 1);
  await page.locator(".wall-curtain button").press("Enter");
  await page.locator("#status[data-state=ready]").waitFor();
  await page.keyboard.press("p");
  await page.locator(".wall-curtain").waitFor();
}
