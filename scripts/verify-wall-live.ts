import { emptyPlacement } from "../test/fixtures/wall-placement";
import assert from "node:assert/strict";
import type { APIResponse, Page, Route, WebSocketRoute } from "playwright-core";
import { liveWorkResult } from "../src/ui/api/live-work";
import type { LiveWorkSnapshot } from "../src/ui/api/types";
import { item, studio, view } from "../test/fixtures/desk";
import { criteriaSnapshot, decisionSnapshot, readyEmptySnapshot, uncoveredSnapshot } from "../test/fixtures/wall-live-work";
import { FIRST_CHOICE, wallDay } from "../test/fixtures/wall-now";
import type { Shot } from "./verify-ui-lib";

const livePath = "/api/desk/live-work";
const placementPath = "/api/desk/placement";
const socketPath = "/ws/desk/live-work";
const evidence = "https://github.com/demo/layout/pull/23";
const privateText = /Review layout|Check sizing|Choose a layout|Checking both display sizes|Prepare preview|Verify sample|\/private|Browser test passed|Fits both displays|example\.ts|github\.com|Keep this unsent|restricted-sentinel/i;
const [parent, child, wait, dormant, finished] = decisionSnapshot.runs;
const sample: LiveWorkSnapshot = {
  ...decisionSnapshot,
  runs: [{
    ...parent, fileBasenames: ["example.ts"],
    criteria: parent.criteria?.map(row => row.evidence ? { ...row, evidence: { ...row.evidence, href: evidence } } : row),
  }, { ...criteriaSnapshot.runs[1], lastEvidenceAt: 9_995_000 }, wait, dormant, { ...finished, state: "completed", endedAt: 9_520_000, outcome: "failed" }],
};

async function readJson(response: APIResponse): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function probe(day: Page, url: string, legacy: boolean) {
  const get = (path: string) => day.request.get(new URL(path, url).href, { maxRedirects: 0 });
  const response = await get(livePath);
  assert.equal(response.status(), legacy ? 404 : 200, "Unexpected live-work capability");
  if (!legacy) {
    const data = await readJson(response);
    const result = liveWorkResult({ ok: true, data });
    assert(result.ok, "Expected a valid v1 snapshot");
    console.log("Stack coverage", result.data.sources.map(row => row.source + "=" + row.state).join(" "));
  }
  const contract = await get("/api/desk/contract");
  const data = await readJson(contract);
  const version = data && typeof data === "object" && "version" in data ? data.version : null;
  assert(contract.ok() && typeof version === "string" && /^2\.\d+\.\d+$/.test(version), "Expected Desk major 2");
  console.log("Desk", version, "GET", livePath, response.status(), legacy ? "legacy" : "v1");
  return version;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const panels = new Map<string, (data: Record<string, unknown>) => boolean>([
  ["/api/desk", data => typeof data.generatedAt === "number" && Array.isArray(data.items) && Array.isArray(data.today)],
  ["/api/desk/studio", data => data.studio === null || isRecord(data.studio) && Array.isArray(data.studio.active)],
  ["/api/desk/my-day", data => typeof data.date === "string" && Array.isArray(data.items) &&
    isRecord(data.work) && isRecord(data.work.selection) && typeof data.work.selection.kind === "string" &&
    isRecord(data.now) && isRecord(data.now.next) && typeof data.now.next.kind === "string"],
]);

async function candidateAsset(route: Route, url: string, wallUrl: string) {
  const { href, pathname, search } = new URL(route.request().url());
  if (href !== url && href !== wallUrl && (search || !/^\/chunk-[\w-]+\.(js|css)$/.test(pathname))) return false;
  const file = Bun.file("dist/ui" + (pathname === "/" ? "/index.html" : pathname));
  const response = await route.fetch({ maxRedirects: 0 });
  if (!response.ok() || !await file.exists() || !(await response.body()).equals(await file.bytes())) return false;
  await route.fulfill({ response });
  return true;
}

function wallRequests(
  url: string, wallUrl: string, violation: () => void,
  respond: (route: Route, path: string) => Promise<Parameters<Route["fulfill"]>[0] | null>,
) {
  const origin = new URL(url).origin;
  return async (route: Route) => {
    const request = route.request();
    const target = new URL(request.url());
    if (request.method() === "GET" && target.origin === origin) {
      if (await candidateAsset(route, url, wallUrl)) return;
      const path = target.pathname;
      if (!target.search && (panels.has(path) || path === "/api/desk/contract" || path === livePath || path === placementPath)) {
        const response = await respond(route, path);
        if (response) return route.fulfill(response);
      }
    }
    violation();
    return route.abort();
  };
}

async function checkStackPanels(day: Page, url: string, wallUrl: string, legacy: boolean) {
  const browser = day.context().browser();
  assert(browser);
  const page = await browser.newPage({ serviceWorkers: "block" });
  const ready = new Set<string>();
  let failures = 0;
  try {
    page.setDefaultTimeout(12_000);
    page.on("pageerror", () => { failures++; });
    await page.routeWebSocket("**/*", ws => {
      if (ws.url() !== url.replace("http:", "ws:") + socketPath.slice(1)) failures++;
    });
    await page.route("**/*", wallRequests(url, wallUrl, () => { failures++; }, async (route, path) => {
      const response = await route.fetch({ maxRedirects: 0 });
      if (path === placementPath && response.status() === 404) return { response };
      if (response.status() !== (legacy && path === livePath ? 404 : 200)) return null;
      const valid = panels.get(path);
      if (valid) {
        const data = await readJson(response);
        if (!isRecord(data) || !valid(data)) return null;
        ready.add(path);
      }
      return { response };
    }));
    await page.goto(wallUrl);
    await page.locator('[data-wall-source][data-state="ready"]').nth(2).waitFor();
    for (const name of ["Needs you", "Now", "Coming up"]) {
      await page.getByRole("region", { name, exact: true }).waitFor();
    }
    const live = page.getByRole("region", { name: "Live work", exact: true });
    await live.locator(legacy ? 'header > p[data-state="unavailable"]' : ".live-coverage").waitFor();
    assert(failures === 0 && ready.size === panels.size, "Stack panel checks failed");
    for (const path of panels.keys()) console.log("Stack GET", path, 200);
  } finally {
    await page.close();
  }
}

async function installSamples(day: Page, url: string, wallUrl: string, version: string, legacy: boolean) {
  const context = day.context();
  const at = new Date().setHours(10, 0, 0, 0);
  await day.clock.install({ time: at });
  let snapshot: unknown = sample;
  let socket: WebSocketRoute | undefined;
  let violations = 0;
  let reads = 0;
  const requests = new Map<string, number>();
  function record(key: string) {
    requests.set(key, (requests.get(key) ?? 0) + 1);
  }
  context.on("weberror", () => { violations++; });
  context.on("console", message => { if (privateText.test(message.text())) violations++; });
  await context.exposeFunction("unexpectedAlert", () => { violations++; });
  await context.routeWebSocket("**/*", ws => {
    if (ws.url() !== url.replace("http:", "ws:") + socketPath.slice(1)) violations++;
    record("WS " + socketPath);
    socket = ws;
    ws.onMessage(() => { violations++; });
  });
  await context.addInitScript(() => {
    if (location.search !== "?view=wall") return;
    const notify = () => { void (window as unknown as Window & { unexpectedAlert(): Promise<void> }).unexpectedAlert(); };
    Object.defineProperty(window, "Notification", { value: Object.assign(function Notification() { notify(); }, { permission: "granted" }) });
    window.alert = notify;
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL) {
        if (document.documentElement.hasAttribute("data-block-socket")) throw new Error("Disconnected");
        super(url);
        this.addEventListener("open", () => { document.documentElement.dataset.connected = "yes"; });
        this.addEventListener("close", () => { delete document.documentElement.dataset.connected; });
      }
    };
  });
  const fixtures = new Map<string, unknown>([
    ["/api/desk/contract", { version }],
    [placementPath, emptyPlacement(at)],
    ["/api/desk", view({
      items: [item({ key: "sample", kind: "decision", title: "Confirm the venue" }),
        item({ key: "urgent", kind: "mail", title: "Workshop update", interrupt: { delivery: "pending", reason: { code: "mail.vip", target: "ada@example.org" } } })],
      today: [{ key: "session", kind: "meeting", title: "Planning", at: at + 300_000, end: at + 2_100_000 }],
    })],
    ["/api/desk/studio", studio()],
    ["/api/desk/my-day", wallDay(at, { kind: "manual", id: "invite" })],
  ]);
  await context.route("**/*", wallRequests(url, wallUrl, () => { violations++; }, async (route, path) => {
    record("GET " + path);
    if (path !== livePath) return fixtures.has(path) ? { json: fixtures.get(path) } : null;
    reads++;
    if (!legacy) return { json: snapshot };
    const response = await route.fetch({ maxRedirects: 0 });
    return response.status() === 404 ? { status: 404, body: "" } : null;
  }));
  return {
    setSnapshot(next: LiveWorkSnapshot) { snapshot = next; },
    readCount: () => reads,
    assertClean() { assert.equal(violations, 0, "Unexpected request, alert, error or log"); },
    report() { console.log("Sample request counts", Object.fromEntries(requests)); },
    async disconnect(wall: Page) {
      await wall.clock.fastForward(300);
      assert(socket);
      await wall.evaluate(() => { document.documentElement.setAttribute("data-block-socket", ""); });
      const connected = wall.locator("html[data-connected]");
      await connected.waitFor();
      await socket.close();
      await connected.waitFor({ state: "detached" });
    },
    async reconnect(wall: Page) {
      const connected = wall.locator("html[data-connected]");
      await wall.evaluate(() => { document.documentElement.removeAttribute("data-block-socket"); });
      await wall.clock.fastForward(5000);
      await connected.waitFor();
      await wall.clock.fastForward(200);
    },
    async change(wall: Page, next: unknown) {
      snapshot = next;
      assert(socket);
      socket.send(JSON.stringify({ type: "desk.live-work.changed", version: 1 }));
      await wall.clock.fastForward(200);
    },
  };
}

export async function wallLive(day: Page, shot: Shot, url = day.url()) {
  const legacy = process.env.THREVA_WALL_LIVE === "legacy";
  const version = await probe(day, url, legacy);
  const wallUrl = new URL("?view=wall", url).href;
  await checkStackPanels(day, url, wallUrl, legacy);
  const samples = await installSamples(day, url, wallUrl, version, legacy);
  await day.goto(url);
  const bar = day.getByRole("textbox", { name: "Capture, or ask", exact: true });
  const draft = "Keep this unsent";
  await bar.fill(draft);
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    samples.setSnapshot(sample);
    const before = samples.readCount();
    const [wall] = await Promise.all([
      day.waitForEvent("popup"),
      day.getByRole("link", { name: "Open Wall" }).press("Enter"),
    ]);
    wall.setDefaultTimeout(5000);
    const button = (name: string) => wall.getByRole("button", { name, exact: true });
    const press = (name: string) => button(name).press("Enter");
    const region = (name: string) => wall.getByRole("region", { name, exact: true });
    const needs = region("Needs you");
    const live = region("Live work");
    const spotlight = wall.locator(".live-spotlight > strong");
    const detail = wall.getByRole("combobox", { name: "Detail" });
    const capture = async (name: string) => {
      await privacy();
      samples.assertClean();
      assert(await wall.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(String(width) + "-" + name, { fullPage: false }, wall);
    };
    const privacy = async (hidden = false) => {
      assert(wall.url() === wallUrl && day.url() === url);
      for (const page of [day, wall]) {
        const allowed = await page.evaluate(concealed => {
          const preferences = Object.keys(localStorage).every(key => {
            const value = localStorage.getItem(key);
            if (value === null) return false;
            if (key === "threva.wall.detail") return ["operational", "rich", "minimal"].includes(value);
            if (key === "threva.wall.group") return ["project", "session"].includes(value);
            return key === "threva.wall.pin" && value === "beta";
          });
          const session = concealed
            ? sessionStorage.length === 1 && sessionStorage.getItem("threva.wall.hidden") === "true"
            : sessionStorage.length === 0;
          return preferences && session;
        }, page === wall && hidden);
        assert(allowed, "Unexpected browser storage");
      }
      assert(await bar.inputValue() === draft, "Day draft changed");
    };
    const hide = async () => {
      await wall.keyboard.press("p");
      await button("Reveal").waitFor();
      const hidden = samples.readCount();
      await wall.clock.fastForward(15_000);
      assert.equal(samples.readCount(), hidden);
      assert.equal(await wall.locator(".wall-live,.wall-panel").count(), 0);
      assert(!privateText.test(await wall.locator("body").ariaSnapshot()));
      await privacy(true);
      await press("Reveal");
      await live.locator(".live-coverage").waitFor();
      await privacy();
    };
    try {
      await wall.setViewportSize({ width, height });
      await needs.getByText("Confirm the venue").waitFor();
      await region("Now").getByText(FIRST_CHOICE).waitFor();
      await region("Coming up").getByText("Planning").waitFor();
      await press("Fullscreen");
      await button("Exit fullscreen").waitFor();
      assert(await wall.evaluate(() => document.fullscreenElement === document.querySelector("main")));
      await press("Exit fullscreen");
      await button("Fullscreen").waitFor();
      if (legacy) {
        await live.getByText("Unavailable", { exact: true }).waitFor();
        assert(samples.readCount() > before);
        await capture("legacy");
        continue;
      }
      await spotlight.getByText("Review layout").waitFor();
      assert.equal(await needs.getByRole("listitem").count(), 1);
      await live.getByText("Claude · Unavailable").waitFor();
      await live.getByText("Completed · Failed").waitFor();
      const progress = (name: string) => live.getByRole("progressbar", { name: "Criteria for " + name });
      assert.equal(await progress("Review layout").getAttribute("aria-valuetext"), "1 of 4 passed, 1 pending, 1 deferred, 1 dropped");
      assert.equal(await progress("Check sizing").getAttribute("aria-valuetext"), "1 of 1 passed");
      assert(await wall.locator(".live-spotlight > .live-progress .live-counts span").last().evaluate(label => {
        const bounds = label.closest(".live-spotlight")?.getBoundingClientRect();
        return bounds && label.getBoundingClientRect().bottom <= bounds.bottom;
      }), "Spotlight clips the parent progress counts");
      await capture("overview");
      await press("Explore live work");
      await wall.locator(".live-group > summary").filter({ hasText: "Demo" }).waitFor();
      await wall.locator(".live-inspect").filter({ hasText: "Review layout" }).press("Enter");
      await wall.locator(".live-tree .live-tree .live-inspect").filter({ hasText: "Check sizing" }).press("Enter");
      await press("Criteria for Review layout");
      await live.getByText("Browser test passed").waitFor();
      const link = live.getByRole("link", { name: "Open evidence" });
      assert.equal(await link.getAttribute("href"), evidence);
      assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
      assert.equal(await link.getAttribute("target"), "_blank");
      await capture("evidence");
      const grouping = wall.getByRole("combobox", { name: "Group by" });
      await grouping.selectOption("session");
      await wall.locator(".live-group > summary").filter({ hasText: "Session 1" }).waitFor();
      await grouping.selectOption("project");
      await press("Criteria for Review layout");
      await hide();
      await detail.selectOption("rich");
      await live.getByText("example.ts").waitFor();
      await press("Criteria for Review layout");
      await hide();
      await detail.selectOption("minimal");
      assert(!privateText.test(await live.innerHTML()));
      await hide();
      await detail.selectOption("operational");
      await press("Pin Check sizing");
      await wall.reload();
      await spotlight.getByText("Check sizing").waitFor();
      await privacy();
      await samples.disconnect(wall);
      samples.setSnapshot(uncoveredSnapshot);
      await wall.clock.fastForward(15_000);
      await live.getByText("Pinned session unavailable").waitFor();
      await press("Unpin");
      samples.setSnapshot(readyEmptySnapshot);
      await wall.clock.fastForward(15_000);
      await live.locator('[data-state="idle"]').nth(4).waitFor();
      samples.setSnapshot(decisionSnapshot);
      await samples.reconnect(wall);
      await spotlight.getByText("Review layout").waitFor();
      assert.equal(await wall.locator(".live-breakdown [role=progressbar]").count(), 0);
      await live.getByText(/Verify sample/).waitFor();
      await samples.change(wall, { ...decisionSnapshot, observedAt: 10_120_000, runs: [parent, child, wait, dormant] });
      await live.getByText(/Verify sample/).waitFor({ state: "hidden" });
      await samples.change(wall, { ...decisionSnapshot, observedAt: 10_290_000, spotlightRunId: null, runs: [
        { ...parent, interacting: undefined, state: "dormant" }, { ...child, state: "dormant" }, wait, dormant,
      ] });
      await live.getByText("No session in the spotlight").waitFor();
      const others = live.locator(".live-others summary");
      assert.equal(await others.count(), 4);
      for (const title of ["Review layout", "Check sizing", "Prepare preview"]) {
        await others.filter({ hasText: title }).locator('[data-state="dormant"]').waitFor();
      }
      await others.filter({ hasText: "Choose a layout" }).locator('[data-state="waiting"]').waitFor();
      await samples.change(wall, { ...sample, runs: [{ ...parent, criteria: [{ id: "a", label: "Opens", state: "passed",
        evidence: { summary: "restricted-sentinel", href: "https://example.invalid/private" } }] }] });
      await live.locator('header > p[data-state="unavailable"]').waitFor();
      assert(!(await wall.locator("body").innerHTML()).includes("restricted-sentinel"));
      await privacy();
    } finally {
      await wall.close();
    }
  }
  samples.assertClean();
  samples.report();
}
