import assert from "node:assert/strict";
import { chromium, type Route } from "playwright-core";
import { DAY, NOW, item, served, view } from "../test/fixtures/desk";

const origin = "http://127.0.0.1:20970";
const visibleHeight = 200;
const desk = view({
  timeZone: "Europe/Zurich",
  items: [
    item({ key: "run", kind: "agent-failed", source: "ranger", title: "Prepare the synthetic preview", attention: "action", urgency: "now",
      why: "Read the synthetic proposal and accept or refuse it.",
      detail: { summary: "The synthetic worker failed because it left an untracked file.", links: [] } }),
    item({ key: "other", kind: "decision", title: "Another synthetic decision", urgency: "this-week" }),
  ],
  agents: { line: "1 agent working, 17 waiting on you", working: [{ title: "Synthetic handout", note: "", since: NOW }], waiting: 17 },
  corrections: [{ kind: "meeting", source: "calendar", mode: "less", label: "Synthetic meetings", createdAt: NOW }],
});
const routes = new Map<string, unknown>([
  ["/api/desk/contract", { version: "2.17.0" }],
  ["/api/desk", desk],
  ["/api/desk/studio", { studio: null }],
  ["/api/desk/wall/v1/displays", { ok: false, error: "Synthetic Wall listener is unavailable." }],
  ["/api/desk/my-day", served({ date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel", weight: 1, children: [] } })],
]);

const unexpected: string[] = [];
const reject = async (route: Route, label: string) => { unexpected.push(label); await route.abort(); };

const browser = await chromium.launch();
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "en", timezoneId: "Europe/Zurich", serviceWorkers: "block" });
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => unexpected.push(error.message));
  await page.clock.install({ time: NOW });
  await page.routeWebSocket("**/*", socket => socket.close());
  await page.context().route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return reject(route, request.method() + " " + url.origin);
    if (request.method() !== "GET") return reject(route, request.method() + " " + url.pathname);
    if (routes.has(url.pathname)) return route.fulfill({ json: routes.get(url.pathname) });
    if (url.pathname === "/" || /^\/[\w-]+\.(js|css)$/.test(url.pathname)) return route.fulfill({ path: "dist/ui" + (url.pathname === "/" ? "/index.html" : url.pathname) });
    return reject(route, request.method() + " " + url.pathname);
  });
  await page.goto(origin);
  const card = page.locator(".cards > .card").first();
  await card.waitFor();
  const box = await card.boundingBox();
  assert(box, "The lead card has no box");
  console.log("lead card y=" + String(Math.round(box.y)) + " height=" + String(Math.round(box.height)) + " viewport=844");
  try {
    assert(box.y + Math.min(box.height, visibleHeight) < 844, "The lead card is not visible in the first 390x844 screen");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "Day must fit the viewport");
    assert.deepEqual(unexpected, []);
    console.log("390px: lead card visible in the first screen");
  } catch (error) {
    failed = true;
    console.error(error instanceof Error ? error.message : String(error));
  }
} finally {
  await browser.close();
}
if (failed) process.exitCode = 1;
