import assert from "node:assert/strict";
import { chromium, type Page, type Route } from "playwright-core";
import { DAY, NOW, item, served, view } from "../test/fixtures/desk";

const origin = "http://127.0.0.1:20970";
const errand = "Book the synthetic venue";
const developmentTitles = ["Choose a synthetic format", "Synthetic preview failed", "Synthetic export blocked"];
const developmentCards = [
  item({ key: "ruling", kind: "decision", title: developmentTitles[0], score: 900, urgency: "now", attention: "action" }),
  item({ key: "failed", kind: "agent-failed", title: developmentTitles[1], score: 800, urgency: "now", attention: "action" }),
  item({ key: "blocked", kind: "agent-blocked", title: developmentTitles[2], score: 700, urgency: "today", attention: "action" }),
];
const personalCard = item({ key: "errand", kind: "reminder", title: errand, attention: "action", urgency: "today", score: 1 });

const desks = {
  mixed: view({ timeZone: "Europe/Zurich", items: [...developmentCards, personalCard] }),
  only: view({ timeZone: "Europe/Zurich", items: developmentCards }),
};

function routesFor(desk: unknown) {
  return new Map<string, unknown>([
    ["/api/desk/contract", { version: "2.18.0" }],
    ["/api/desk", desk],
    ["/api/desk/studio", { studio: null }],
    ["/api/desk/wall/v1/displays", { ok: false, error: "Synthetic Wall listener is unavailable." }],
    ["/api/desk/my-day", served({ date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel", weight: 1, children: [] } })],
  ]);
}

async function focused(page: Page, selector: string) {
  return page.locator(selector).evaluate(el => el === document.activeElement);
}

async function openLane(page: Page) {
  const lane = page.locator(".development-toggle");
  await lane.waitFor();
  assert.equal(await lane.getAttribute("aria-expanded"), "false", "The development lane starts collapsed");
  assert.match(await lane.innerText(), /Development/);
  assert.match(await lane.innerText(), /3 cards/);
  for (let i = 0; i < 80 && !await focused(page, ".development-toggle"); i++) await page.keyboard.press("Tab");
  assert(await focused(page, ".development-toggle"), "The development lane must be reachable with Tab");
  await page.keyboard.press("Enter");
  assert.equal(await lane.getAttribute("aria-expanded"), "true");
  const list = page.locator(".development-list > li");
  assert.equal(await list.count(), 3, "The lane lists every development card");
  const text = await page.locator(".development-list").innerText();
  for (const title of developmentTitles) assert(text.includes(title), `The lane must list ${title}`);
  const footer = await page.locator("aside.rail").innerText();
  for (const title of developmentTitles) assert.equal(footer.split(title).length - 1, 1, `${title} must appear exactly once in the Day footer`);
  assert.equal(await page.getByRole("list", { name: "Waiting on you" }).count(), 0, "Delegated must not list waiting cards");
}

async function run(width: number, scenario: "mixed" | "only") {
  const routes = routesFor(desks[scenario]);
  const unexpected: string[] = [];
  const reject = async (route: Route, label: string) => { unexpected.push(label); await route.abort(); };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en", timezoneId: "Europe/Zurich", serviceWorkers: "block" });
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
    const cards = page.locator(".cards");
    await cards.waitFor();
    if (scenario === "mixed") {
      await page.locator(".cards .card .q").filter({ hasText: errand }).waitFor();
      const day = await cards.innerText();
      assert(day.includes("1 card"), "Only the personal card counts");
      for (const title of developmentTitles) assert(!day.includes(title), `${title} must not appear in Day`);
      assert.equal(await page.locator(".day-brief").getByText(errand, { exact: true }).count(), 1, "The briefing leads with the personal card");
      assert.equal(await page.locator(".day-brief").getByText(developmentTitles[0]).count(), 0, "The briefing must not name a development card");
    } else {
      await page.getByText("No cards in this queue.").waitFor();
      assert.equal(await page.locator(".cards .card").count(), 0, "Day has no card when only development cards exist");
      assert.equal(await page.locator(".day-brief").getByText(developmentTitles[0]).count(), 0);
    }
    await openLane(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "Day must fit the viewport");
    assert.deepEqual(unexpected, []);
    console.log(`${width}px ${scenario}: Day shows only personal cards, the development lane lists all three by keyboard`);
  } finally {
    await browser.close();
  }
}

let failed = false;
for (const width of [390, 1440]) {
  for (const scenario of ["mixed", "only"] as const) {
    try {
      await run(width, scenario);
    } catch (error) {
      failed = true;
      console.error(`${width}px ${scenario}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
if (failed) process.exitCode = 1;
