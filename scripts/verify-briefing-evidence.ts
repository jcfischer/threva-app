import { POLL_MS } from "../src/ui/queue/use-desk";
import assert from "node:assert/strict";
import { chromium, type Locator, type Page, type Route } from "playwright-core";
import { DAY, NOW, item, served, view } from "../test/fixtures/desk";
import { CONVERSATION_ID, detail, said, answered } from "../test/fixtures/conversation";

const origin = "http://127.0.0.1:20970";
const title = "Approve the synthetic print proof";
const key = "synthetic-print-proof";
const question = "Why before noon?";
const evidenceTitle = "Synthetic printer deadline: approve before noon";
const evidencePath = "/synthetic-deadline";
const why = "The synthetic printer needs approval before noon.";
const otherTitle = "Another synthetic decision";
const conversationPath = "/api/conversations/" + CONVERSATION_ID;
const asksPath = "/api/conversations/asks";
const source = { kind: "desk-card", key, title } as const;
const evidence = [{ id: "ev-1", kind: "note", title: evidenceTitle, availability: "available", url: origin + evidencePath }] as const;
const desk = view({
  timeZone: "Europe/Zurich",
  items: [
    item({ key: "other", kind: "reminder", title: otherTitle, urgency: "this-week" }),
    item({ key, kind: "reminder", title, attention: "action", dueAt: "2026-11-13T12:00:00+01:00", dueFrom: "source",
      why,
      detail: { summary: "Synthetic deadline evidence", links: [], evidence: [{ kind: "note", title: evidenceTitle, url: origin + evidencePath }] },
      conversationSource: source,
      deadlineEvidence: [...evidence],
    }),
  ],
});

const routes = new Map<string, unknown>([
  ["/api/desk/contract", { version: "2.23.0" }],
  ["/api/desk/portfolio/outcomes/trend", {
    version: "a".repeat(64), day: DAY, dayStartedAt: NOW - 36000000, canRecord: false,
    trend: { outcome: "situational-awareness", goal: "G11", maturity: "provisional",
      openings: [], counterevidence: [], helped: null, missed: null, unknown: null, upkeepMinutes: null, proposal: null },
  }],
  ["/api/desk", desk],
  ["/api/desk/studio", { studio: null }],
  ["/api/desk/wall/v1/displays", { ok: false, error: "Synthetic Wall listener is unavailable." }],
  ["/api/desk/my-day", served({ date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel", weight: 1, children: [] } })],
  [conversationPath, detail({ title: question })],
  [conversationPath + "/entries", { entries: [said("q", question), answered("a", "Inspect the synthetic printer deadline.")] }],
]);

interface Write { path: string; body: Record<string, unknown> }
type Reply = (body: Record<string, unknown>) => { status: number; json: unknown };

const accepted: Reply = () => ({ status: 201, json: { ok: true, conversation: detail().conversation, reference: { card: source, evidence } } });
const refused = (reason: string, status: number, error: string): Reply => () => ({ status, json: { ok: false, error, refusal: { reason, card: source, evidence: ["ev-1"] } } });

async function assertSelected(page: Page) {
  const cardTitles = page.locator(".cards .card .q");
  await cardTitles.filter({ hasText: title }).waitFor();
  assert.deepEqual(await cardTitles.allInnerTexts(), [title], "Only the selected card may be the front card");
  assert.equal(await page.locator(".cards .card .q").filter({ hasText: otherTitle }).count(), 0, "The unselected card must not be the front card");
  assert.match(await page.locator(".whyline").innerText(), new RegExp(why.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "The why line must belong to the selected card");
}

async function focused(locator: Locator) {
  return locator.evaluate(el => el === document.activeElement);
}

async function tabTo(page: Page, locator: Locator, what: string) {
  for (let i = 0; i < 60 && !await focused(locator); i++) await page.keyboard.press("Tab");
  assert(await focused(locator), `${what} must be reachable with Tab`);
}

async function keyboardSelect(page: Page) {
  await tabTo(page, page.getByRole("button", { name: `Open ${title} in Day`, exact: true }), "The briefing card");
  await page.keyboard.press("Enter");
  await assertSelected(page);
  assert(await focused(page.locator(".whyline")), "Selecting the briefing card must restore keyboard focus in Day");
}

async function reject(route: Route, unexpected: string[], label: string) {
  unexpected.push(label);
  await route.abort();
}

async function installRoutes(page: Page, writes: Write[], unexpected: string[], reply: Reply) {
  await page.context().route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return reject(route, unexpected, request.method() + " " + url.origin);
    if (request.method() !== "GET") {
      const body = request.postDataJSON() as Record<string, unknown>;
      writes.push({ path: url.pathname, body });
      if (url.pathname === asksPath) {
        const { status, json } = reply(body);
        return route.fulfill({ status, json });
      }
      return reject(route, unexpected, request.method() + " " + url.pathname);
    }
    if (routes.has(url.pathname)) return route.fulfill({ json: routes.get(url.pathname) });
    if (url.pathname === conversationPath + "/stream") return route.fulfill({ status: 204 });
    if (url.pathname === evidencePath) return route.fulfill({ contentType: "text/html", body: `<p>${evidenceTitle}</p>` });
    if (url.pathname === "/" || /^\/[\w-]+\.(js|css)$/.test(url.pathname)) return route.fulfill({ path: "dist/ui" + (url.pathname === "/" ? "/index.html" : url.pathname) });
    return reject(route, unexpected, request.method() + " " + url.pathname);
  });
}

async function openBriefingCard(page: Page, writes: Write[]) {
  await page.goto(origin);
  const brief = page.locator(".day-brief");
  await brief.getByText(title, { exact: true }).waitFor();
  assert.match(await brief.innerText(), /Due.*12:00/);
  await page.locator(".cards .card .q").filter({ hasText: otherTitle }).waitFor();
  assert.equal(await page.getByRole("group", { name: "Asking about", exact: true }).count(), 0, "No reference may be attached before a briefing card is opened");
  await keyboardSelect(page);
  assert.equal(writes.length, 0, "Selecting a card must not submit context or perform a Desk write");
  const bar = page.getByRole("region", { name: "Capture, or ask", exact: true });
  const chip = bar.getByRole("group", { name: "Asking about", exact: true });
  await chip.waitFor();
  assert.equal(await bar.getByRole("group", { name: "Asking about", exact: true }).count(), 1, "Exactly one reference may be attached");
  assert.equal(await chip.getByText(title, { exact: true }).count(), 1, "The reference names the Day card");
  const remove = chip.getByRole("button", { name: `Remove reference: ${title}`, exact: true });
  assert(await remove.isVisible(), "The reference must be removable");
  const input = bar.getByRole("textbox");
  await input.fill(question);
  assert.equal(writes.length, 0, "Typing must not submit a question or card context");
  return { bar, chip, remove, input };
}

async function assertFits(page: Page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "The page must fit the viewport");
}

async function sendWithReference(page: Page, writes: Write[], width: number) {
  const { bar, input } = await openBriefingCard(page, writes);
  await assertFits(page);
  await input.press("Enter");
  const open = page.getByRole("button", { name: "Open the conversation", exact: true });
  await open.waitFor();
  assert.equal(writes.length, 1);
  const sent = writes[0];
  assert.equal(sent.path, asksPath);
  assert.equal(sent.body.text, question);
  assert.match(String(sent.body.startId), /^[0-9a-f-]{36}$/);
  assert.deepEqual(sent.body.reference, { card: source, evidence: ["ev-1"] }, "The request carries the Day card and its evidence");
  assert.equal(sent.body.localOnly, true, "A reference is only sent for local processing");
  assert.equal(await bar.getByRole("group", { name: "Asking about", exact: true }).count(), 0, "The reference is spent once it is sent");
  const link = bar.getByRole("link", { name: evidenceTitle, exact: true });
  await tabTo(page, link, "The cited evidence");
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.keyboard.press("Enter")]);
  await popup.getByText(evidenceTitle, { exact: true }).waitFor();
  await popup.close();
  await open.click();
  const conversation = page.locator(".conversation");
  await conversation.getByText("Inspect the synthetic printer deadline.", { exact: true }).waitFor();
  await conversation.getByRole("button", { name: "Back", exact: true }).click();
  const back = bar.getByRole("button", { name: `Back to the card: ${title}`, exact: true });
  await tabTo(page, back, "Back to the card");
  await page.keyboard.press("Enter");
  await assertSelected(page);
  assert(await focused(page.locator(".whyline")), "Returning to the card must restore keyboard focus in Day");
  await page.getByRole("group", { name: "View", exact: true }).getByRole("button", { name: "Week", exact: true }).click();
  await page.locator(".cards").waitFor({ state: "detached" });
  await tabTo(page, back, "Back to the card from another view");
  await page.keyboard.press("Enter");
  await assertSelected(page);
  assert(await focused(page.locator(".whyline")), "Returning from another view must restore keyboard focus in Day");
  assert.equal(writes.length, 1, "Opening evidence and returning must not write");
  console.log(`${width}px: reference chip, explicit send with reference, evidence opened and return to the same card with focus passed`);
}

async function removeThenSend(page: Page, writes: Write[], width: number) {
  const { chip, remove, input } = await openBriefingCard(page, writes);
  await tabTo(page, remove, "The remove control");
  await page.keyboard.press("Enter");
  await chip.waitFor({ state: "detached" });
  assert.equal(writes.length, 0, "Removing the reference must not write");
  await input.press("Enter");
  await page.getByRole("button", { name: "Open the conversation", exact: true }).waitFor();
  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0]?.body ?? {}).sort(), ["startId", "text"], "A removed reference must not be sent");
  await assertSelected(page);
  console.log(`${width}px: removing the reference excludes it from the request`);
}

async function refusedSend(page: Page, writes: Write[], width: number, message: string) {
  const { bar, chip, input } = await openBriefingCard(page, writes);
  await input.press("Enter");
  await bar.getByRole("alert").getByText(message, { exact: true }).waitFor();
  assert.equal(writes.length, 1);
  assert.equal(writes[0]?.body.localOnly, true);
  assert.equal(await page.getByRole("button", { name: "Open the conversation", exact: true }).count(), 0, "A refused question starts no conversation");
  assert.equal(await input.inputValue(), question, "A refusal keeps the typed question");
  assert.equal(await chip.count(), 1, "A refusal keeps the reference so the person can decide");
  await Promise.all([page.waitForResponse(response => response.url() === origin + asksPath), input.press("Enter")]);
  await bar.getByRole("alert").getByText(message, { exact: true }).waitFor();
  assert.deepEqual(writes.map(write => write.path), [asksPath, asksPath]);
  assert.deepEqual(writes[1]?.body.reference, writes[0]?.body.reference);
  assert.equal(writes[1]?.body.localOnly, true);
  await assertFits(page);
  console.log(`${width}px: refusal "${message}" is visible and nothing is opened`);
}

const unverified = "Access to the evidence behind this card could not be verified. Nothing was sent.";
const missing = "The card or the evidence behind its deadline is no longer there. Nothing was sent.";

function blockedAsk(change: "older" | "withdrawn" | "replacement" | "unverified") {
  return async (page: Page, writes: Write[], width: number) => {
    if (change === "older") await page.route(origin + "/api/desk/contract", route => route.fulfill({ json: { version: "2.22.0" } }));
    const { bar, chip, input } = await openBriefingCard(page, writes);
    if (change !== "older") {
      const updated = structuredClone(desk);
      const link = updated.items[1].deadlineEvidence?.[0];
      assert(link);
      if (change === "withdrawn") updated.items.pop();
      else if (change === "replacement") link.id = "different";
      else link.availability = "unverified";
      await page.route(origin + "/api/desk", route => route.fulfill({ json: updated }));
      await page.clock.fastForward(POLL_MS + 100);
    }
    const message = change === "withdrawn" ? missing : unverified;
    await chip.getByText(message, { exact: true }).waitFor();
    assert.equal(await chip.getByRole("link").count(), 0);
    await input.press("Enter");
    await bar.getByRole("alert").getByText(message, { exact: true }).waitFor();
    assert.equal(await input.inputValue(), question);
    assert.deepEqual(writes, []);
    await assertFits(page);
    console.log(`${width}px: ${change} reference blocks the ask before submission`);
  };
}

const scenarios: { name: string; reply: Reply; run: (page: Page, writes: Write[], width: number) => Promise<void> }[] = [
  { name: "send", reply: accepted, run: sendWithReference },
  { name: "remove", reply: accepted, run: removeThenSend },
  ...(["older", "withdrawn", "replacement", "unverified"] as const).map(name => ({ name, reply: accepted, run: blockedAsk(name) })),
  { name: "send-time unverified", reply: refused("evidence-unverified", 409, "Synthetic served text."), run: (page, writes, width) => refusedSend(page, writes, width, unverified) },
  { name: "revoked", reply: refused("evidence-revoked", 409, "Synthetic served text one."), run: (page, writes, width) => refusedSend(page, writes, width, "Access to the evidence behind this card was withdrawn. Nothing was sent.") },
  { name: "missing", reply: refused("evidence-missing", 409, "Synthetic served text two."), run: (page, writes, width) => refusedSend(page, writes, width, missing) },
  { name: "local", reply: refused("local-unavailable", 503, "Synthetic served text three."), run: (page, writes, width) => refusedSend(page, writes, width, "No local model is available. Nothing was sent. A question that carries a card is answered only by a local model.") },
  { name: "unknown", reply: refused("future-reason", 409, "Synthetic served text four."), run: (page, writes, width) => refusedSend(page, writes, width, "Synthetic served text four.") },
];

const browser = await chromium.launch();
const failures: string[] = [];
try {
  for (const width of [390, 1440]) {
    for (const scenario of scenarios) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en", timezoneId: "Europe/Zurich", serviceWorkers: "block" });
      page.setDefaultTimeout(3000);
      const writes: Write[] = [];
      const unexpected: string[] = [];
      page.on("pageerror", error => unexpected.push(error.message));
      await page.clock.install({ time: NOW });
      await page.routeWebSocket("**/*", socket => socket.close());
      await installRoutes(page, writes, unexpected, scenario.reply);
      try {
        await scenario.run(page, writes, width);
        assert.deepEqual(unexpected, []);
      } catch (error) {
        const message = `${width}px ${scenario.name}: ${error instanceof Error ? error.message : String(error)}`;
        failures.push(message);
        console.error(message);
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}
if (failures.length) process.exitCode = 1;
