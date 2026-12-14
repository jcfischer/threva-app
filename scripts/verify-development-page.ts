import assert from "node:assert/strict";
import { chromium, type Page, type Route } from "playwright-core";
import { DAY, NOW, item, served, view } from "../test/fixtures/desk";

const origin = "http://127.0.0.1:20970";
const errand = "Book the synthetic venue";
const titles = { ruling: "Choose a synthetic format", failed: "Synthetic preview failed", blocked: "Synthetic export blocked" };
const developmentCards = [
  item({ key: "ruling", kind: "decision", title: titles.ruling, score: 900, urgency: "now", attention: "action",
    actions: [{ id: "ranger.rule", role: "primary", wired: true }],
    explanation: { sentence: "The synthetic agent needs a format.", choices: [{ label: "Synthetic CSV", consequence: "Simple.", ruling: "Use CSV." }] } }),
  item({ key: "failed", kind: "agent-failed", title: titles.failed, score: 800, urgency: "now", attention: "action" }),
  item({ key: "blocked", kind: "agent-blocked", title: titles.blocked, score: 700, urgency: "today", attention: "action" }),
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

const focusedIn = (page: Page, selector: string) => page.evaluate(sel => document.activeElement?.closest(sel) !== null && document.activeElement !== document.body, selector);

async function tabUntil(page: Page, done: () => Promise<boolean>, what: string) {
  for (let i = 0; i < 120 && !await done(); i++) await page.keyboard.press("Tab");
  assert(await done(), `${what} must be reachable with Tab`);
}

async function assertPage(page: Page, width: number) {
  const development = page.locator(".development-page");
  await development.waitFor();
  const text = await development.innerText();
  for (const title of Object.values(titles)) assert.equal(text.split(title).length - 1, 1, `${title} must be listed exactly once`);
  assert(!text.includes(errand), "The development page must not list personal cards");
  assert.equal(await development.locator(".development-list > li").count(), 3);
  const waitingAt = text.indexOf("Stopped or escalated");
  assert(waitingAt >= 0 && waitingAt < text.indexOf("Decisions"), "Stopped or escalated cards come before decisions");
  await tabUntil(page, () => focusedIn(page, ".development-page"), "A card action on the development page");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}px: the page must fit the viewport`);
}

async function assertDay(page: Page, scenario: "mixed" | "only") {
  const cards = page.locator(".cards");
  await cards.waitFor();
  if (scenario === "mixed") {
    await page.locator(".cards .card .q").filter({ hasText: errand }).waitFor();
    const day = await cards.innerText();
    assert(day.includes("1 card"), "Only the personal card counts");
    for (const title of Object.values(titles)) assert(!day.includes(title), `${title} must not appear in Day`);
  } else {
    await page.getByText("No cards in this queue.").waitFor();
  }
  const footer = await page.locator("aside.rail").innerText();
  for (const title of Object.values(titles)) assert(!footer.includes(title), `${title} must not be listed in the Day footer`);
  assert.equal(await page.locator("aside.rail .development-list").count(), 0, "The Day footer has no card list");
  assert.match(await page.locator("aside.rail button.slot").filter({ hasText: "Development" }).innerText(), /Development\s*· 3 cards/);
}

async function openVia(page: Page, entry: "switch" | "footer") {
  if (entry === "footer") {
    const line = page.locator("aside.rail button.slot").filter({ hasText: "Development" });
    await tabUntil(page, () => line.evaluate(el => el === document.activeElement), "The footer Development line");
  } else {
    const tab = page.getByRole("group", { name: "View", exact: true }).getByRole("button", { name: "Development", exact: true });
    await tabUntil(page, () => tab.evaluate(el => el === document.activeElement), "The Development view");
    await page.keyboard.press("Enter");
    assert.equal(await tab.getAttribute("aria-pressed"), "true");
    return;
  }
  await page.keyboard.press("Enter");
}

async function run(width: number, scenario: "mixed" | "only", entry: "switch" | "footer" | "url") {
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
    if (entry === "url") {
      await page.goto(origin + "/?view=development");
    } else {
      await page.goto(origin);
      await assertDay(page, scenario);
      await openVia(page, entry);
      assert.equal(await page.locator("aside.rail").count(), 0, "The Day footer is not part of the page");
    }
    await assertPage(page, width);
    assert.deepEqual(unexpected, []);
    console.log(`${width}px ${scenario} via ${entry}: development page lists all three once, action reachable by keyboard`);
  } finally {
    await browser.close();
  }
}

let failed = false;
for (const width of [390, 1440]) {
  for (const [scenario, entry] of [["mixed", "switch"], ["mixed", "footer"], ["only", "footer"], ["mixed", "url"]] as const) {
    try {
      await run(width, scenario, entry);
    } catch (error) {
      failed = true;
      console.error(`${width}px ${scenario} via ${entry}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
if (failed) process.exitCode = 1;
