import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium, type Locator } from "playwright-core";
import { answered, CONVERSATION_ID, detail, said } from "../test/fixtures/conversation";
import { DAY, served, view } from "../test/fixtures/desk";

async function checkFollowUp(screen: Locator) {
  const task = screen.getByRole("button", { name: "Balance task", exact: true });
  const target = screen.getByLabel("What to make");
  const make = screen.getByRole("button", { name: "Make", exact: true });
  await task.waitFor();
  assert(await task.isEnabled(), "Balance task must be enabled");
  await target.waitFor();
  assert(await target.isEnabled(), "The destination picker must be enabled");
  const south = "Balance task · South";
  const option = target.locator("option").filter({ hasText: /^Balance task · South$/ });
  assert.equal(await option.count(), 1, "South must be offered");
  assert(await option.isEnabled(), "South must be enabled");
  await target.selectOption({ label: south });
  assert.equal(await target.locator("option:checked").innerText(), south);
  await make.waitFor();
  assert(await make.isEnabled(), "Make must be enabled");
}

const dashboard = process.env.MC_UI_DIR;
if (!dashboard) throw new Error("Set MC_UI_DIR to the built Mission Control dashboard-v2 directory.");
const source = { owner: "graph-node" as const, id: "example/demo#7" };
const denied = { owner: "graph-node" as const, id: "example/demo#8" };
const exchange = detail({ title: "Plan the workshop", activity: { lastAt: "2026-12-10T08:00:00Z", status: "waiting" }, links: [source, denied] });
exchange.sources = [{ ref: source, state: "available", title: "Workshop outline", policy: "local", context: "Book room seven.", url: "https://example.invalid/project/7" }, { ref: denied, state: "unavailable", reason: "unauthorized" }];
const history = [said("e1", "Where is the workshop?"), answered("e2", "We agreed on room seven.")];
const path = "/api/conversations/" + CONVERSATION_ID;
const targets = ["North", "South"].map(label => ({ capabilityId: "balance.task.create", connectionId: label.toLowerCase(), label: "Balance task · " + label }));
const archived = { ...exchange, conversation: { ...exchange.conversation, id: "c-2", title: "Earlier workshop", state: "archived" } };
const archivedPath = "/api/conversations/" + archived.conversation.id;
const routes = new Map<string, unknown>([
  ["/api/desk/contract", { version: "2.14.0" }],
  ["/api/desk", { ...view(), areas: [], sources: [], systems: [], corrections: [], mailRules: [], mailSweeps: [], mailDigests: [], decisions: [], deferred: [], notes: [], goals: [], ahead: [], voice: { enabled: false }, ask: { maps: [] }, agents: { line: "Idle", working: [], waiting: 0 }, interruptions: {}, snoozeTimes: [], vips: [], autonomy: { types: [], done: [] } }],
  ["/api/desk/studio", { studio: null }],
  ["/api/desk/my-day", served({ date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel", weight: 1, children: [] } })],
  [archivedPath, archived],
  [archivedPath + "/entries", { entries: history }],
  [archivedPath + "/proposals", { proposals: [], grants: [] }],
  [path, exchange],
  [path + "/entries", { entries: history }],
  [path + "/proposals", { proposals: [], grants: [] }],
  ["/api/conversations/capabilities", { types: [{ type: "balance-task", label: "Balance task", status: "ready", egress: "local", fields: [] }] }],
  ["/api/desk/drafts", { targets }],
]);
const origin = "http://127.0.0.1:20961";
const browser = await chromium.launch();
try {
  const controls = await browser.newPage();
  await controls.setContent(`<main><button disabled>Balance task</button><label>What to make<select><option>Balance task · North</option></select></label><button disabled>Make</button></main>`);
  const sample = controls.locator("main");
  await assert.rejects(checkFollowUp(sample), /Balance task must be enabled/);
  await sample.locator("button").first().evaluate(button => { button.removeAttribute("disabled"); });
  await assert.rejects(checkFollowUp(sample), /South must be offered/);
  await sample.locator("select").evaluate(select => { select.append(new Option("Balance task · South")); });
  await assert.rejects(checkFollowUp(sample), /Make must be enabled/);
  await controls.close();
  const full = { linkedRecord: true, sourceContext: true, denialNotice: true, task: true, destination: true };
  for (const [client, width] of [["Threva", 390], ["Threva", 1440], ["Mission Control", 1440]] as const) {
    const mc = client === "Mission Control";
    const page = await browser.newPage({ serviceWorkers: "block", locale: "en", viewport: { width, height: 844 } });
    page.setDefaultTimeout(3500);
    const errors: string[] = [];
    const reads = new Set<string>();
    page.on("pageerror", error => { errors.push(error.message); });
    await page.routeWebSocket("**/*", socket => socket.close());
    await page.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || url.pathname === "/api/desk/studio/session") return route.abort();
      if (request.method() !== "GET") {
        errors.push(request.method() + " " + url.pathname);
        return route.abort();
      }
      const p = url.pathname;
      if (p === "/" || /^\/[\w-]+\.(js|css)$/.test(p)) return route.fulfill({ path: join(mc ? dashboard : "dist/ui", p === "/" ? "index.html" : p) });
      reads.add(p);
      if (p === "/api/conversations/overview") {
        const { conversation } = url.searchParams.get("state") === "archived" ? archived : exchange;
        return route.fulfill({ json: { rows: [{ conversation, latest: null, match: null, linked: [] }] } });
      }
      if (routes.has(p)) return route.fulfill({ json: routes.get(p) });
      if (p === path + "/stream" || p === archivedPath + "/stream") return route.fulfill({ status: 204 });
      return route.fulfill({ status: 404 });
    });
    await page.goto(origin + (mc ? "/?desk=conversation" : "/"));
    if (!mc) await page.getByRole("button", { name: "Conversations", exact: true }).click();
    const screen = page.locator(mc ? ".dcv" : ".conversation");
    const open = async (title: string, base: string) => {
      await page.getByText(title, { exact: true }).first().click();
      await screen.getByText(title, { exact: true }).waitFor();
      await screen.getByText("Where is the workshop?", { exact: true }).waitFor();
      await screen.getByText("We agreed on room seven.", { exact: true }).waitFor();
      assert(reads.has(base) && reads.has(base + "/entries"));
    };
    await open(exchange.conversation.title, path);
    const composer = screen.getByRole("textbox", { name: /^Message/ });
    assert(await composer.isEnabled());
    const task = screen.getByRole("button", { name: "Balance task", exact: true });
    const target = screen.getByLabel("What to make");
    const link = screen.locator('a[href="https://example.invalid/project/7"]');
    await link.waitFor();
    await Promise.all([task.waitFor(), target.waitFor()]);
    const attach = screen.getByRole("button", { name: /^(link|attach|add) (a |another )?(source|record)/i });
    assert.equal(await attach.count(), 0);
    const result = {
      linkedRecord: await link.isVisible(),
      sourceContext: await screen.getByText("Book room seven.", { exact: true }).isVisible(),
      denialNotice: await screen.getByText("Unavailable", { exact: true }).isVisible(),
      task: await task.isVisible(),
      destination: await target.isVisible(),
    };
    if (result.task && result.destination) {
      await checkFollowUp(screen);
      assert(reads.has("/api/conversations/capabilities") && reads.has(path + "/proposals") && reads.has("/api/desk/drafts"));
    }
    if (!mc) {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.equal(await screen.getByText(denied.id, { exact: false }).count(), 0);
    }
    assert.deepEqual(result, full);
    await screen.getByRole("button", { name: mc ? "Leave" : "Back", exact: true }).click();
    await page.getByText("Archived", { exact: true }).first().click();
    await open(archived.conversation.title, archivedPath);
    assert(await composer.isDisabled());
    if (!mc) {
      assert.equal(await task.count(), 0);
      assert.equal(await target.count(), 0);
    }
    assert(await screen.getByRole("button", { name: "Send", exact: true }).isDisabled());
    assert(await screen.getByRole("button", { name: "Restore", exact: true }).isEnabled());
    console.log(client, width, "resumed, archived send disabled", result);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
