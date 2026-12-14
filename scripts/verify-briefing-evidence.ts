import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { DAY, NOW, item, served, view } from "../test/fixtures/desk";
import { CONVERSATION_ID, detail, said, answered } from "../test/fixtures/conversation";

const dayOnly = process.argv.includes("--day-only");
const origin = "http://127.0.0.1:20970";
const title = "Approve the synthetic print proof";
const key = "synthetic-print-proof";
const question = "Why before noon?";
const evidenceTitle = "Synthetic printer deadline: approve before noon";
const evidencePath = "/synthetic-deadline";
const desk = view({
  timeZone: "Europe/Zurich",
  items: [
    item({ key: "other", kind: "decision", title: "Another synthetic decision", urgency: "this-week" }),
    item({ key, kind: "decision", title, attention: "action", dueAt: "2026-11-13T12:00:00+01:00", dueFrom: "source",
      why: "The synthetic printer needs approval before noon.",
      detail: { summary: "Synthetic deadline evidence", links: [], evidence: [{ kind: "note", title: evidenceTitle, url: origin + evidencePath }] },
    }),
  ],
});

async function keyboardSelect(page: Page) {
  const open = page.getByRole("button", { name: `Open ${title} in Day`, exact: true });
  for (let i = 0; i < 40 && !await open.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
  assert(await open.evaluate(el => el === document.activeElement), "The briefing card must be reachable with Tab");
  await page.keyboard.press("Enter");
  await page.locator(".cards .card .q").filter({ hasText: title }).waitFor();
  assert(await page.locator(".whyline").evaluate(el => el === document.activeElement), "Selecting the briefing card must restore keyboard focus in Day");
}

const browser = await chromium.launch();
const failures: string[] = [];
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en", timezoneId: "Europe/Zurich", serviceWorkers: "block" });
    page.setDefaultTimeout(3000);
    const writes: { path: string; body: unknown }[] = [];
    const unexpected: string[] = [];
    page.on("pageerror", error => unexpected.push(error.message));
    await page.clock.install({ time: NOW });
    await page.routeWebSocket("**/*", socket => socket.close());
    await page.context().route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) {
        unexpected.push(request.method() + " " + url.origin);
        await route.abort();
        return;
      }
      if (request.method() !== "GET") {
        writes.push({ path: url.pathname, body: request.postDataJSON() as unknown });
        if (url.pathname === "/api/conversations/asks") {
          await route.fulfill({ json: { ok: true, conversation: detail().conversation } });
        } else {
          unexpected.push(request.method() + " " + url.pathname);
          await route.abort();
        }
        return;
      }
      const conversationPath = "/api/conversations/" + CONVERSATION_ID;
      const routes = new Map<string, unknown>([
        ["/api/desk/contract", { version: "2.16.0" }],
        ["/api/desk", desk],
        ["/api/desk/studio", { studio: null }],
        ["/api/desk/wall/v1/displays", { ok: false, error: "Synthetic Wall listener is unavailable." }],
        ["/api/desk/my-day", served({ date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel", weight: 1, children: [] } })],
        [conversationPath, detail({ title: question })],
        [conversationPath + "/entries", { entries: [said("q", question), answered("a", "Inspect the synthetic printer deadline.")] }],
      ]);
      if (routes.has(url.pathname)) await route.fulfill({ json: routes.get(url.pathname) });
      else if (url.pathname === conversationPath + "/stream") await route.fulfill({ status: 204 });
      else if (url.pathname === evidencePath) await route.fulfill({ contentType: "text/html", body: `<p>${evidenceTitle}</p>` });
      else if (url.pathname === "/" || /^\/[\w-]+\.(js|css)$/.test(url.pathname)) await route.fulfill({ path: "dist/ui" + (url.pathname === "/" ? "/index.html" : url.pathname) });
      else {
        unexpected.push(request.method() + " " + url.pathname);
        await route.abort();
      }
    });
    try {
      await page.goto(origin);
      const brief = page.locator(".day-brief");
      await brief.getByText(title, { exact: true }).waitFor();
      assert.match(await brief.innerText(), /Due.*12:00/);
      await page.locator(".cards .card .q").filter({ hasText: "Another synthetic decision" }).waitFor();
      await keyboardSelect(page);
      assert.equal(writes.length, 0, "Selecting a card must not submit context or perform a Desk write");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "Day must fit the viewport");
      const bar = page.getByRole("region", { name: "Capture, or ask", exact: true });
      const input = bar.getByRole("textbox");
      await input.fill(question);
      assert.equal(writes.length, 0, "Typing must not submit a question or card context");
      if (!dayOnly) {
        const remove = bar.getByRole("button", { name: /remove.*reference|remove.*context/i });
        assert.equal(await remove.count(), 1, "#370 requires one visible removable reference before sending; the existing local ask boundary cannot carry a Desk reference");
        assert(await remove.isVisible());
        await bar.getByText(title, { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        assert.deepEqual(unexpected, []);
        console.log(`${width}px: visible removable reference prerequisite passed; request and evidence journey still require the Cortex contract`);
        continue;
      }
      await input.press("Enter");
      await page.getByRole("button", { name: "Open the conversation", exact: true }).waitFor();
      assert.equal(writes.length, 1);
      assert.equal(writes[0]?.path, "/api/conversations/asks");
      const sent = writes[0]?.body;
      assert(sent && typeof sent === "object" && "text" in sent && "startId" in sent);
      assert.equal(sent.text, question);
      assert.match(String(sent.startId), /^[0-9a-f-]{36}$/);
      assert.deepEqual(Object.keys(sent).sort(), ["startId", "text"], "The existing question has no attached reference");
      await page.getByRole("button", { name: "Open the conversation", exact: true }).click();
      const conversation = page.locator(".conversation");
      await conversation.getByText("Inspect the synthetic printer deadline.", { exact: true }).waitFor();
      await conversation.getByRole("button", { name: "Back", exact: true }).click();
      await page.locator(".cards .card .q").filter({ hasText: title }).waitFor();
      assert.deepEqual(unexpected, []);
      console.log(`${width}px: Day noon deadline, Tab/Enter selection, focus, explicit text-only request and same-card return passed`);
    } catch (error) {
      const message = `${width}px: ${error instanceof Error ? error.message : String(error)}`;
      failures.push(message);
      console.error(message);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
if (failures.length) process.exitCode = 1;
