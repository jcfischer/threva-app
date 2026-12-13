import assert from "node:assert/strict";
import { chromium, type Locator } from "playwright-core";
import { balanceRows, catalog, snapshot } from "../test/fixtures/balance";
import { served, view } from "../test/fixtures/desk";
import { outlineFixture, row } from "../test/fixtures/outline";
import { POLL_MS } from "../src/ui/queue/use-desk";

const origin = "http://127.0.0.1:20936";
const outline = outlineFixture();
outline.outline.children.push(row("area:study", { title: "Learning" }));
async function verify(scope: Locator, area: typeof balanceRows[number]) {
  const line = scope.locator(`[data-balance-area="${area.areaId}"]`);
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  const legend = `Actual ${pct(area.actualShare)} · Target ${pct(area.targetShare)}`;
  assert.equal(await line.locator("strong").innerText(), area.areaTitle);
  assert((await line.innerText()).includes(legend));
  assert((await line.innerText()).includes(`Completed ${area.completions}`));
  const meter = line.getByRole("meter", { name: area.areaTitle, exact: true });
  assert.equal(await meter.getAttribute("title"), `${area.areaTitle} · ${legend}`);
  assert.equal(await meter.getAttribute("aria-valuenow"), String(area.actualShare));
  assert.equal(await meter.locator("i").evaluate(node => node.style.width), pct(area.actualShare));
  assert.equal(await meter.locator("b").evaluate(node => node.style.left), pct(area.targetShare));
  assert((await scope.innerText()).includes("Task completions this week"));
}
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en" });
    page.setDefaultTimeout(5000);
    await page.clock.install();
    const errors: string[] = [];
    let areas = balanceRows;
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") {
        errors.push(url.pathname);
        return route.abort();
      }
      switch (url.pathname) {
        case "/": return route.fulfill({ path: "dist/ui/index.html" });
        case "/api/desk/contract": return route.fulfill({ json: { version: "2.14.0" } });
        case "/api/desk": return route.fulfill({ json: { ...view(), mirror: { balance: { areas } } } });
        case "/api/desk/studio": return route.fulfill({ json: { studio: null } });
        case "/api/desk/my-day": return route.fulfill({ json: served(outline) });
        case "/api/desk/wall/v1/catalog": return route.fulfill({ json: catalog });
        case "/api/desk/portfolio/plan": return route.fulfill({ json: { ...snapshot, balance: areas } });
        default: return /^\/chunk-[\w-]+\.(css|js)$/.test(url.pathname)
          ? route.fulfill({ path: `dist/ui${url.pathname}` })
          : route.fulfill({ status: 404 });
      }
    });
    await page.goto(origin);
    const navigation = (name: string) => page.getByRole("group", { name: "View" }).getByRole("button", { name, exact: true }).click();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await navigation("Everything");
    const refresh = async (order: typeof balanceRows) => {
      areas = order;
      const refreshed = page.waitForResponse(origin + "/api/desk");
      await page.clock.fastForward(POLL_MS + 100);
      await refreshed;
    };
    for (const order of [balanceRows, balanceRows.toReversed()]) {
      await refresh(order);
      for (const area of balanceRows) {
        await button(area.areaTitle).click();
        await verify(page.locator(".cur"), area);
        await page.locator(".anch").first().click();
      }
    }
    await button("Work").click();
    await refresh(balanceRows.filter(area => area.areaId !== "area:work"));
    await page.getByText("This week’s share is unavailable.").waitFor();
    assert.equal(await page.locator(".cur .plan-share").count(), 0);
    await refresh(balanceRows);
    const work = balanceRows.find(area => area.areaId === "area:work");
    assert(work);
    await verify(page.locator(".cur"), work);
    await navigation("Portfolio");
    await button("Balance & planning").click();
    const plan = page.locator(".portfolio-planning");
    for (const area of balanceRows) await verify(plan, area);
    const refreshPlan = async (next: typeof balanceRows) => {
      await button("Draft a weekly plan").click();
      areas = next;
      const response = page.waitForResponse(origin + "/api/desk/portfolio/plan");
      await button("Cancel").click();
      await response;
      await button("Draft a weekly plan").waitFor();
      for (const area of next) await verify(plan, area);
      assert.deepEqual(await plan.locator(".plan-share strong").allInnerTexts(), next.map(area => area.areaTitle));
    };
    await refreshPlan(balanceRows.toReversed());
    await refreshPlan(balanceRows.filter(area => area.areaId !== "area:me"));
    assert.equal(await plan.locator('[data-balance-area="area:me"]').count(), 0);
    assert.equal(await plan.getByRole("meter", { name: "Me", exact: true }).count(), 0);
    assert.doesNotMatch(await plan.innerText(), /Actual 96%|Completed 24/);
    await refreshPlan(balanceRows);
    assert.deepEqual(errors, []);
    console.log(width, "Everything and Portfolio matched 4%, 0%, 96% by ID in both orders, through loss and recovery");
    await page.close();
  }
} finally {
  await browser.close();
}
