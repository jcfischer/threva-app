import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { createI18n, LOCALES, type Locale } from "../src/ui/i18n";
import { item, studio, view } from "../test/fixtures/desk";
import { wallDay } from "../test/fixtures/wall-now";
import { placementScenario, scenarios } from "../test/fixtures/wall-placement";

const output = process.argv[2];
assert(output, "Pass an output directory for synthetic Wall screenshots");
mkdirSync(output, { recursive: true });
const at = Date.UTC(2026, 11, 12, 10);
const url = new URL("http://wall.invalid/?view=wall");
const identifiers = /request-(?:none|first|second)|\b(?:alpha|beta|s0|s1|p1)\b|\/private|github\.com/i;
const aliases = /Atlas|Birch|Cedar/;

async function verify(page: Page, locale: Locale, width: number, name: (typeof scenarios)[number]) {
  const { t } = createI18n(locale);
  const { live, placement } = placementScenario(name, at);
  const fixtures = new Map<string, unknown>([
    ["/api/desk/contract", { version: "2.4.0" }],
    ["/api/desk", view({
      generatedAt: at, items: [item({ key: "sample", kind: "decision", title: "Confirm the venue" })],
      today: [{ key: "session", kind: "meeting", title: "Planning", at: at + 300_000, end: at + 2_100_000 }],
    })],
    ["/api/desk/studio", studio()],
    ["/api/desk/my-day", wallDay(at, { kind: "manual", id: "invite" })],
    ["/api/desk/live-work", live],
    ["/api/desk/placement", placement],
  ]);
  let violations = 0;
  let reads = 0;
  const context = page.context();
  context.on("weberror", () => { violations++; });
  context.on("console", message => { if (identifiers.test(message.text()) || aliases.test(message.text())) violations++; });
  context.on("dialog", dialog => { violations++; void dialog.dismiss(); });
  await context.routeWebSocket("**/*", socket => {
    if (socket.url() !== "ws://wall.invalid/ws/desk/live-work") violations++;
    socket.onMessage(() => { violations++; });
  });
  await context.route("**/*", route => {
    const request = route.request();
    const target = new URL(request.url());
    if (request.method() === "GET" && target.origin === url.origin) {
      if (target.href === url.href) return route.fulfill({ path: "dist/ui/index.html" });
      if (!target.search && /^\/chunk-[\w-]+\.(js|css)$/.test(target.pathname)) {
        return route.fulfill({ path: "dist/ui" + target.pathname });
      }
      if (!target.search && fixtures.has(target.pathname)) {
        if (target.pathname === "/api/desk/placement") reads++;
        return route.fulfill({ json: fixtures.get(target.pathname) });
      }
    }
    violations++;
    return route.abort();
  });
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(at);
  await page.goto(url.href);
  await page.locator('[data-wall-source][data-state="ready"]').nth(2).waitFor();
  assert.equal(await page.locator(".wall-panel").count(), 3);
  assert.equal(await page.locator("html").getAttribute("lang"), locale);

  const body = page.locator("body");
  const state = page.locator(`.live-placement[data-placement="${name}"]`);
  const stateText = t(`wall.placement.${name === "refused" ? "none" : name}`);
  async function capture(stage: "overview" | "explore") {
    await state.last().waitFor();
    assert.equal(await state.count(), placement.observations.length);
    for (const text of await state.allTextContents()) assert(text.includes(stateText));
    assert.equal(await page.locator(".live-standalone").count(), name === "refused" ? 1 : 0);
    assert.equal(page.url(), url.href);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert(await page.evaluate(() => sessionStorage.length === 0 && localStorage.length === 0));
    assert(await page.locator(stage === "overview" ? ".live-placement" : ".live-placement-details").evaluateAll(items =>
      items.every(item => {
        const bounds = item.getBoundingClientRect();
        return bounds.top >= 0 && bounds.left >= 0 && bounds.bottom <= innerHeight && bounds.right <= innerWidth;
      })), "Placement outside the viewport");
    assert.doesNotMatch(await body.innerText(), identifiers);
    assert.doesNotMatch(await body.ariaSnapshot(), identifiers);
    assert.equal(violations, 0, "Unexpected request, alert, error or log");
    await page.screenshot({ path: join(output, `${locale}-${width}-${name}-${stage}.png`), animations: "disabled" });
  }
  await capture("overview");
  await page.getByRole("button", { name: t("wall.live.explore"), exact: true }).click();
  const details = page.locator(".live-placement-details");
  await details.last().waitFor();
  assert.equal(await details.count(), placement.observations.length);
  assert.equal(await page.locator(".live-inspect").count(), live.runs.length);
  const text = (await details.allTextContents()).join("\n");
  for (const observation of placement.observations) {
    for (const target of observation.targets) {
      assert(target.alias && text.includes(target.alias));
      if (target.decision === "refused") assert(text.includes(t(`wall.placement.reason.${target.reason}`)));
    }
    if (observation.runId) assert(text.includes(t(`wall.placement.receipt.${observation.receipt}`)));
    if (observation.cleanup) assert(text.includes(t(`wall.placement.cleanup.${observation.cleanup}`)));
    if (observation.slot) assert(text.includes(t(`wall.placement.slot.${observation.slot}`)));
  }
  if (name === "disconnected") {
    assert.equal(await page.locator(".live-capacity").count(), 0);
    assert.equal(await page.locator(".live-budget").innerText(), t("wall.placement.expiredBudget"));
  }
  if (name === "assigned") {
    assert.equal(await page.locator(".live-capacity").count(), 2);
    assert.match(await page.locator(".live-budget").innerText(), /12.*30/);
  }
  await capture("explore");
  if (name === "assigned") {
    const before = reads;
    await page.keyboard.press("p");
    const reveal = page.getByRole("button", { name: t("wall.privacy.reveal"), exact: true });
    await reveal.waitFor();
    assert.doesNotMatch(await body.ariaSnapshot(), aliases);
    assert.equal(await state.count(), 0);
    assert(await page.evaluate(() => localStorage.length === 0 && sessionStorage.length === 1 &&
      sessionStorage.getItem("threva.wall.hidden") === "true"));
    await reveal.click();
    await state.last().waitFor();
    assert(reads > before);
    await page.locator(".wall-live header select").selectOption("minimal");
    assert.doesNotMatch(await body.innerText(), aliases);
    assert.equal(await details.count(), 0);
    assert(await page.evaluate(() => sessionStorage.length === 0 && localStorage.length === 1 &&
      localStorage.getItem("threva.wall.detail") === "minimal"));
  }
  assert.equal(violations, 0, "Unexpected request, alert, error or log");
}

const browser = await chromium.launch({ headless: true });
try {
  for (const locale of LOCALES) {
    for (const viewport of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
      for (const name of scenarios) {
        console.log(locale, viewport.width, name);
        const page = await browser.newPage({ viewport, locale, timezoneId: "UTC", serviceWorkers: "block" });
        try {
          await verify(page, locale, viewport.width, name);
        } finally {
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
