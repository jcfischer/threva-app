import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { answered, CONVERSATION_ID, detail, said } from "../test/fixtures/conversation";
import { DAY, served, view } from "../test/fixtures/desk";

const dashboard = process.env.MC_UI_DIR;
if (!dashboard) throw new Error("Set MC_UI_DIR to the built Mission Control dashboard-v2 directory.");
const source = { owner: "graph-node" as const, id: "example/demo#7" };
const exchange = detail({ title: "Plan the workshop", links: [source] });
exchange.sources = [{ ref: source, state: "available", title: "Workshop outline", policy: "local", context: "Book room seven.", url: "https://example.invalid/project/7" }];
const history = [said("e1", "Where is the workshop?"), answered("e2", "We agreed on room seven.")];
const path = "/api/conversations/" + CONVERSATION_ID;
const targets = ["North", "South"].map(label => ({ capabilityId: "balance.task.create", connectionId: label.toLowerCase(), label: "Balance task · " + label }));
const routes = new Map<string, unknown>([
  ["/api/desk/contract", { version: "2.14.0" }],
  ["/api/desk", { ...view(), areas: [], sources: [], systems: [], corrections: [], mailRules: [], mailSweeps: [], mailDigests: [], decisions: [], deferred: [], notes: [], goals: [], ahead: [], voice: { enabled: false }, ask: { maps: [] }, agents: { line: "Idle", working: [], waiting: 0 }, interruptions: {}, snoozeTimes: [], vips: [], autonomy: { types: [], done: [] } }],
  ["/api/desk/studio", { studio: null }],
  ["/api/desk/my-day", served({ date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel", weight: 1, children: [] } })],
  ["/api/conversations/overview", { rows: [{ conversation: exchange.conversation, latest: null, match: null, linked: [] }] }],
  [path, exchange],
  [path + "/entries", { entries: history }],
  [path + "/proposals", { proposals: [], grants: [] }],
  ["/api/conversations/capabilities", { types: [{ type: "balance-task", label: "Balance task", fields: [] }] }],
  ["/api/desk/drafts", { targets }],
]);
const origin = "http://127.0.0.1:20961";
const browser = await chromium.launch();
try {
  const results = [];
  for (const client of ["Threva", "Mission Control"]) {
    const mc = client === "Mission Control";
    const page = await browser.newPage({ serviceWorkers: "block", locale: "en" });
    page.setDefaultTimeout(3500);
    const errors: string[] = [];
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
      if (routes.has(p)) return route.fulfill({ json: routes.get(p) });
      if (p === path + "/stream") return route.fulfill({ status: 204 });
      return route.fulfill({ status: 404 });
    });
    await page.goto(origin + (mc ? "/?desk=conversation" : "/"));
    if (!mc) await page.getByRole("button", { name: "Conversations", exact: true }).click();
    await page.getByText(exchange.conversation.title, { exact: true }).first().click();
    await page.getByText("We agreed on room seven.", { exact: true }).first().waitFor();
    const result = { source: await page.getByText("Workshop outline", { exact: true }).isVisible(), task: await page.getByRole("button", { name: "Balance task", exact: true }).isVisible(), target: await page.getByLabel("What to make").isVisible() };
    console.log(client, result);
    results.push(result);
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.deepEqual(results[0], results[1]);
} finally {
  await browser.close();
}
