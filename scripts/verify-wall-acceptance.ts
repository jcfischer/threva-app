import assert from "node:assert/strict";
import type { WebSocketRoute } from "playwright-core";
import { studio, view } from "../test/fixtures/desk";
import { wallDay } from "../test/fixtures/wall-now";
import { operational } from "../test/fixtures/wall-snapshot";
import { readyEmptySnapshot } from "../test/fixtures/wall-live-work";
import type { Journey } from "./verify-ui-lib";

const origin = "http://wall-12345.localhost:12345";
const dayOrigin = "http://day.invalid";
const path = "/api/desk/wall/v1/";
const headers = { "X-Desk-Api-Version": "2.6.0" };

function sample(at: number) {
  const snapshot = operational();
  const op = snapshot.operational;
  op.needsYou = ["Approve invitations", "Review the schedule", "Choose a venue", "Check room availability"]
    .map((title, i) => ({ id: `decision-${i}`, kind: "decision", title }));
  const task = { id: "task", title: "Prepare the design review", context: ["Studio", "Design"], dueDate: "2027-01-12" };
  op.now = { ...task, selection: "manual" };
  op.comingUp = ["Planning", "Service review", "Design discussion"].map((title, i) => ({
    id: `meeting-${i}`, kind: "meeting", title, start: at + i * 3600000, end: at + i * 3600000 + 1800000,
  }));
  op.comingUp.push({ ...task, kind: "todo" });
  return snapshot;
}

export const wallAcceptance: Journey = async (day, shot) => {
  const context = day.context();
  const at = Date.UTC(2026, 11, 12, 10);
  await day.clock.install({ time: at });
  let snapshot = sample(at);
  let socket: WebSocketRoute | undefined;
  let reads = 0;
  let unsupported = false;
  let revoked = false;
  let bookmark = true;
  let violations = 0;
  const assets = new Map([["/", "wall.html"], ["/wall.js", "wall.js"], ["/wall.css", "wall.css"]]);
  const dayApi = new Map<string, unknown>([
    [path + "displays", { displays: [], origin }],
    ["/api/desk/contract", { version: "2.6.0" }],
    ["/api/desk", view()], ["/api/desk/studio", studio()],
    ["/api/desk/my-day", wallDay(at, { kind: "automatic" })],
  ]);
  context.on("weberror", () => { violations++; });
  await context.routeWebSocket("**/*", ws => {
    if (ws.url() !== origin.replace("http:", "ws:") + path + "changes") violations++;
    socket = ws;
    ws.onMessage(() => { violations++; });
  });
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (bookmark && url.href === dayOrigin + "/?view=wall" && request.isNavigationRequest()) {
      return route.fulfill({ path: "dist/ui/index.html" });
    }
    if (request.method() === "GET" && !url.search) {
      if (url.origin === dayOrigin && request.frame().page() === day) {
        if (url.pathname === "/") return route.fulfill({ path: "dist/ui/index.html" });
        if (/^\/chunk-[\w-]+\.(js|css)$/.test(url.pathname)) return route.fulfill({ path: "dist/ui" + url.pathname });
        if (!bookmark && dayApi.has(url.pathname)) return route.fulfill({ json: dayApi.get(url.pathname), headers });
      }
      if (url.origin === origin) {
        const asset = assets.get(url.pathname);
        if (asset) return route.fulfill({ path: "dist/ui/" + asset });
        if (url.pathname === path + "capabilities") {
          if (revoked) return route.fulfill({ status: 401 });
          return route.fulfill({ headers, json: { version: unsupported ? 2 : 1 } });
        }
        if (!unsupported && url.pathname === path + "snapshot") {
          reads++;
          const observedAt = await request.frame().page().evaluate(() => Date.now());
          return route.fulfill({ headers, json: { ...snapshot, observedAt, expiresAt: observedAt + 30000 } });
        }
      }
    }
    violations++;
    return route.abort();
  });
  await day.goto(dayOrigin + "/?view=wall");
  await day.getByRole("alert").waitFor();
  assert.equal(violations, 0);
  bookmark = false;
  await day.goto(dayOrigin);
  const bar = day.locator(".bar1 input");
  await bar.fill("Synthetic draft");
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    snapshot = sample(at);
    unsupported = false;
    const ready = day.waitForEvent("popup");
    await day.locator("a.open-wall").press("Enter");
    const wall = await ready;
    wall.setDefaultTimeout(5000);
    try {
      await wall.setViewportSize({ width, height });
      const live = wall.locator(".wall-live");
      await live.waitFor();
      assert.equal(wall.url(), origin + "/");
      assert(await wall.evaluate(() => window.opener === null && document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));
      await shot(`${width}-overview`, { fullPage: false }, wall);
      for (const name of ["needs-you", "coming-up"]) {
        const panel = wall.locator(`[data-panel="${name}"]`);
        assert.equal(await panel.locator("li").count(), 3);
        await panel.locator("button").press("Enter");
        assert.equal(await panel.locator("li").count(), 4);
      }
      for (const selector of [".wall-attention", ".wall-next-list", ".wall-next-row:last-child", "[data-panel=now]"]) {
        const panel = wall.locator(selector);
        await panel.locator("summary").first().press("Enter");
        await panel.locator("details[open] p").first().waitFor();
      }
      await wall.locator(".live-criteria-toggle").first().press("Enter");
      await wall.locator(".live-criteria").waitFor();
      await wall.locator(".wall-live header button").press("Enter");
      await wall.locator(".live-inspect").first().press("Enter");
      await wall.locator(".live-tree .btn").first().press("Enter");
      await wall.locator(".live-pin").waitFor();
      await shot(`${width}-explore`, { fullPage: false }, wall);
      await wall.getByRole("button", { name: "Fullscreen", exact: true }).press("Enter");
      const exit = wall.getByText("Exit fullscreen");
      await exit.waitFor();
      const previous = reads;
      await wall.keyboard.press("p");
      await wall.locator(".wall-curtain").waitFor();
      assert.equal(await wall.locator("section, details").count(), 0);
      assert(await wall.evaluate(() => document.fullscreenElement !== null && localStorage.length === 0));
      await shot(`${width}-hidden`, { fullPage: false }, wall);
      await wall.keyboard.press("Enter");
      await live.waitFor();
      assert(reads > previous);
      assert.equal(await wall.locator("details[open], .live-pin, .live-criteria").count(), 0);
      await exit.press("Enter");
      snapshot.operational.coverage.studio = "unavailable";
      snapshot.operational.liveWork = readyEmptySnapshot;
      socket?.send("changed");
      await wall.getByText("Studio unavailable").waitFor();
      await wall.locator('.live-coverage [data-state="idle"]').nth(4).waitFor();
      await shot(`${width}-source-loss`, { fullPage: false }, wall);
      snapshot = sample(at);
      await wall.clock.runFor(15100);
      await wall.locator(".live-spotlight").getByText("Review layout", { exact: true }).waitFor();
      revoked = true;
      const rejected = wall.waitForResponse(response => response.status() === 401 && response.url() === origin + path + "capabilities");
      await socket?.close({ code: 1008 });
      await rejected;
      await wall.locator('#status[data-state="denied"]').waitFor();
      assert.equal(await wall.locator("section").count(), 0);
      revoked = false;
      unsupported = true;
      const before = reads;
      await wall.reload();
      await wall.locator('#status[data-state="upgrade"]').waitFor();
      assert.equal(reads, before);
      await shot(`${width}-upgrade`, { fullPage: false }, wall);
      assert.equal(await bar.inputValue(), "Synthetic draft");
      assert.equal(violations, 0);
    } finally {
      await wall.close();
    }
  }
};
