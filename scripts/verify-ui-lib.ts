import { emptyPlacement } from "../test/fixtures/wall-placement";
import { readyEmptySnapshot } from "../test/fixtures/wall-live-work";
import { wallLive } from "./verify-wall-live";
import { wallAcceptance } from "./verify-wall-acceptance";
import { join } from "node:path";
import type { DeskView, MyDayOutline, OutlineRow, StudioList } from "../src/ui/api/types";
import type { Page } from "playwright-core";
import { en } from "../src/ui/i18n/en";
import { item, studio, thread, view } from "../test/fixtures/desk";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { CHOICE_CONTEXT, FIRST_CHOICE, LONG_CHOICE, wallDay } from "../test/fixtures/wall-now";

export type Shot = (label: string, options?: { fullPage: boolean }, target?: Page) => Promise<void>;
export type Journey = (page: Page, shot: Shot) => Promise<void>;

async function showsThreva(page: Page): Promise<void> {
  if ((await page.title()) !== "Threva") throw new Error(`Page title is "${await page.title()}", not "Threva": the stack serves another UI. Check CORTEX_DIR supports mc.ui.dir.`);
  await page.getByRole("heading", { level: 1, name: "Threva" }).waitFor();
  await page.getByRole("group", { name: "View" }).waitFor();
}

async function switchView(page: Page, name: "Day" | "Week" | "Everything" | "Conversations"): Promise<void> {
  const button = page.getByRole("group", { name: "View" }).getByRole("button", { name });
  await button.click();
  if ((await button.getAttribute("aria-pressed")) !== "true") throw new Error(`The ${name} button is not pressed after a click.`);
}

async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
  await page.getByText("Loading…", { exact: true }).first().waitFor({ state: "hidden", timeout: 20_000 });
}

async function loaded(page: Page, loadingText: string): Promise<void> {
  await page.getByText(loadingText).waitFor({ state: "hidden", timeout: 20_000 });
}

export const journeys = {
  "wall-acceptance": wallAcceptance,
  "wall-live": wallLive,
  wall: async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const bar = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    const draft = "Unsent Wall check";
    await bar.fill(draft);
    const [wall] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("link", { name: "Open Wall" }).click(),
    ]);
    const url = new URL("?view=wall", page.url()).href;
    try {
      await wall.locator('[data-wall-source="desk"][data-state="ready"]').waitFor();
      if (wall.url() !== url || await wall.evaluate(() => window.opener !== null)) throw new Error("Wall opened with unexpected state.");
      await wall.getByRole("button", { name: "Fullscreen", exact: true }).click();
      await wall.getByRole("button", { name: "Exit fullscreen" }).waitFor();
      await wall.getByRole("button", { name: "Exit fullscreen" }).click();
      await wall.getByRole("button", { name: "Fullscreen", exact: true }).waitFor();
      if (await wall.evaluate(() => Boolean(document.fullscreenElement))) throw new Error("Wall stayed in fullscreen.");
      await wall.getByRole("button", { name: "Fullscreen", exact: true }).click();
      await wall.getByRole("button", { name: "Exit fullscreen" }).waitFor();
      await wall.evaluate(() => document.exitFullscreen());
      await wall.getByRole("button", { name: "Fullscreen", exact: true }).waitFor();
      await wall.reload();
      await wall.locator('[data-wall-source="desk"][data-state="ready"]').waitFor();
    } finally {
      await wall.close();
    }
    if (await bar.inputValue() !== draft) throw new Error("Opening Wall changed the Day draft.");
    await page.goto(url);
    await page.locator('[data-wall-source="desk"][data-state="ready"]').waitFor();
    for (const [width, height] of [[1280, 720], [1920, 1080]] as const) {
      await page.setViewportSize({ width, height });
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(`Wall overflows at ${width}px.`);
      await shot(String(width), { fullPage: false });
    }
  },
  "wall-privacy": async (page, shot) => {
    await showsThreva(page);
    const draft = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    await draft.fill("A draft");
    await draft.press("p");
    if (await draft.inputValue() !== "A draftp") throw new Error("Day did not receive the p key.");
    await page.goto(new URL("?view=wall", page.url()).href);
    const hide = page.getByRole("button", { name: en["wall.privacy.hide"], exact: true });
    const reveal = page.getByRole("button", { name: en["wall.privacy.reveal"], exact: true });
    const needs = page.getByRole("heading", { name: en["wall.panel.needs"], exact: true });
    const syntheticTitle = "Synthetic planning meeting";
    async function checkCurtain() {
      await reveal.waitFor();
      const tree = (await page.getByRole("main").ariaSnapshot()).replaceAll(" [active]", "");
      if (tree !== `- main:\n  - heading "${en["wall.privacy.hidden"]}" [level=1]\n  - button "${en["wall.privacy.reveal"]}"`) throw new Error(`Unexpected accessibility tree while hidden: ${tree}`);
      if (await page.title() !== en["wall.privacy.hidden"]) throw new Error("A hidden Wall has an unexpected page title.");
      if (!(await reveal.evaluate(element => document.activeElement === element))) throw new Error("Reveal did not receive focus.");
    }
    await page.locator('[data-wall-source="desk"][data-state="ready"]').waitFor();
    await needs.waitFor();
    await page.getByRole("region", { name: en["wall.panel.needs"], exact: true }).evaluate((panel, title) => {
      const sample = document.createElement("p");
      sample.textContent = title;
      panel.append(sample);
      document.title = title;
    }, syntheticTitle);
    if (!(await page.getByRole("main").ariaSnapshot()).includes(syntheticTitle)) throw new Error("The synthetic title is missing before hiding.");
    await page.getByRole("button", { name: en["wall.fullscreen.enter"], exact: true }).click();
    await page.getByRole("button", { name: en["wall.fullscreen.exit"], exact: true }).waitFor();
    await page.keyboard.press("p");
    await checkCurtain();
    if (!(await page.getByRole("main").evaluate(element => document.fullscreenElement === element))) throw new Error("Hiding Wall exited fullscreen.");
    await page.evaluate(() => document.exitFullscreen());
    await checkCurtain();
    await shot("hidden");
    await page.reload();
    await checkCurtain();
    await shot("hidden-after-reload");
    await reveal.press("Enter");
    await needs.waitFor();
    if (!(await hide.evaluate(element => document.activeElement === element))) throw new Error("Hide did not receive focus.");
    await shot("revealed");
    await hide.focus();
    await page.keyboard.down("Enter");
    await checkCurtain();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    if (!(await reveal.isVisible())) throw new Error("Holding Enter revealed the hidden Wall.");
    await checkCurtain();
    await page.keyboard.down("Enter");
    await hide.waitFor();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    if (!(await hide.isVisible())) throw new Error("Holding Enter hid Wall again.");
    await needs.waitFor();
  },
  "wall-attention": async (page, shot) => {
    const decision = item({ key: "venue", kind: "decision", title: "Confirm the venue" });
    const handoff = item({
      key: "draft-reply", kind: "mail-handoff",
      title: "Review the draft reply about the proposed workshop dates and accessibility requirements",
      detail: { summary: "Synthetic handoff body", links: [] },
    });
    const waiting = { ...thread("agenda", true), question: "Which topics go on the workshop agenda?" };
    const next = { ...thread("plan", true), question: "Who will lead the next planning session?" };
    const quiet = { ...thread("quiet", false), question: "A thread that can wait" };
    let items = [handoff, decision];
    let topics = studio(waiting, next, quiet);
    let blockStudio = false;

    await page.context().route("**/api/desk", route => route.fulfill({ json: view({ items }) }));
    await page.context().route("**/api/desk/live-work", route => route.fulfill({ json: readyEmptySnapshot }));
    await page.context().route("**/api/desk/placement", route => route.fulfill({ json: emptyPlacement() }));
    await page.context().route("**/api/desk/studio", route => blockStudio ? route.abort("failed") : route.fulfill({ json: topics }));
    await page.reload();
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    await page.getByText(decision.title, { exact: true }).waitFor();
    const dayThen = page.locator(".nextline");
    await dayThen.getByRole("button", { name: next.question, exact: true }).waitFor();
    const dayOrder = [decision.title, ...(await dayThen.getByRole("button").allTextContents())];
    if (dayOrder.join("|") !== [decision.title, handoff.title, waiting.question, next.question].join("|")) {
      throw new Error(`Day showed an unexpected queue: ${dayOrder.join(", ")}.`);
    }

    await page.clock.install();
    await page.goto(new URL("?view=wall", page.url()).href);
    const panel = page.getByRole("region", { name: en["wall.panel.needs"], exact: true });
    const titles = panel.getByRole("listitem");
    const empty = panel.getByText(en["wall.attention.empty"], { exact: true });
    const partial = panel.getByText(en["wall.attention.partial"], { exact: true });
    const checkTitles = async (expected: string[]) => {
      if ((await titles.allTextContents()).join("|") !== expected.join("|")) throw new Error("Unexpected Needs you order.");
      if (await panel.getByRole("link").count() !== expected.length ||
          await panel.getByText(handoff.detail.summary, { exact: true }).count()) throw new Error("Needs you displayed content beyond titles.");
    };

    const more = panel.getByText(en["wall.attention.more"].replace("{count}", "1"), { exact: true });
    await more.waitFor();
    await checkTitles(dayOrder.slice(0, 3));
    for (const [width, height] of [[1280, 720], [680, 900]] as const) {
      await page.setViewportSize({ width, height });
      if (await panel.evaluate(element => element.scrollWidth > element.clientWidth)) throw new Error(`Needs you overflows its panel at ${width}px.`);
      await shot(`titles-${width}`, { fullPage: false });
    }

    await page.setViewportSize({ width: 1280, height: 720 });
    await more.click();
    await checkTitles(dayOrder);
    await shot("expanded");
    for (const name of [decision.title, handoff.title, next.question]) {
      const [detail] = await Promise.all([
        page.waitForEvent("popup"),
        panel.getByRole("link", { name, exact: true }).press("Enter"),
      ]);
      try {
        await detail.locator(".cards").getByText(name, { exact: true }).first().waitFor({ timeout: 5000 });
        if (await detail.evaluate(() => window.opener !== null)) throw new Error("Card retained a Wall opener.");
        await detail.goto(new URL("#key=removed", detail.url()).href);
        await detail.getByText(en["wall.attention.gone"], { exact: true }).waitFor({ timeout: 5000 });
        if (await detail.locator(".cards").count()) throw new Error("Old card stayed actionable after navigation.");
      } finally {
        await detail.close();
      }
    }
    await panel.getByRole("button", { name: en["wall.attention.less"] }).click();
    await checkTitles(dayOrder.slice(0, 3));
    blockStudio = true;
    await page.clock.fastForward(15_000);
    await partial.waitFor();
    await checkTitles([decision.title, handoff.title]);
    if (await empty.count() || await more.count()) throw new Error("Needs you showed claims about unavailable items.");
    await shot("partial");

    blockStudio = false;
    await page.clock.fastForward(15_000);
    await more.waitFor();
    await checkTitles(dayOrder.slice(0, 3));
    await shot("recovered");

    items = [];
    topics = studio(quiet);
    await page.clock.fastForward(15_000);
    await empty.waitFor();
    await checkTitles([]);
    await shot("empty");
  },
  "wall-next": async (page, shot) => {
    await showsThreva(page);
    const start = await page.evaluate(() => new Date().setHours(10, 0, 0, 0));
    const minute = 60_000;
    const end = start + 30 * minute;
    const title = "Planning the coordination handoff for the next set of synthetic review sessions with the working group";
    const following = "Synthetic follow-up review";
    const attendee = "Synthetic private guest";
    const note = "Synthetic private notes";
    const description = "Synthetic private description";
    const widget = page.getByRole("region", { name: en["wall.panel.next"], exact: true });
    await page.clock.install({ time: start + 5 * minute });
    await page.context().route("**/api/desk", async route => {
      const response = await route.fetch();
      if (!response.ok()) {
        await route.fulfill({ response });
        return;
      }
      await route.fulfill({
        response,
        json: {
          ...await response.json() as DeskView,
          today: [
            { key: "wall-sample-1", kind: "meeting", title, at: start, end, note, attendees: [attendee], description },
            { key: "wall-sample-2", kind: "meeting", title: following, at: end + 30 * minute, end: end + 60 * minute },
          ],
        },
      });
    });

    const wallUrl = new URL("?view=wall", page.url()).href;
    await page.reload();
    const day = page.getByRole("region", { name: en["day.label"], exact: true });
    const dayMeeting = day.locator(".slot.ev").filter({ hasText: title });
    await dayMeeting.waitFor();
    const timeRange = await dayMeeting.locator(".faint").first().textContent();
    if (!timeRange) throw new Error("Day did not show the synthetic meeting time range.");

    await page.goto(wallUrl);
    const row = widget.getByRole("listitem").filter({ hasText: title });
    await row.getByText(timeRange, { exact: true }).waitFor();
    const wraps = await row.getByText(title, { exact: true }).evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length > 1;
    });
    if (!wraps) throw new Error("The long meeting title did not wrap.");
    if (await row.getByText(timeRange, { exact: true }).evaluate(element => element.scrollWidth > element.clientWidth)) {
      throw new Error("The meeting time overflows its column.");
    }
    const contents = await widget.ariaSnapshot();
    if ([attendee, note, description].some(value => contents.includes(value))) throw new Error("Coming up exposes private event details.");
    await shot("meeting-wraps");
    const [meeting] = await Promise.all([
      page.waitForEvent("popup"),
      row.getByText(timeRange, { exact: true }).click(),
    ]);
    try {
      await meeting.getByRole("heading", { name: title, exact: true }).waitFor({ timeout: 5000 });
      await meeting.getByText(note, { exact: true }).waitFor({ timeout: 5000 });
      await shot("meeting-detail", { fullPage: false }, meeting);
    } finally {
      await meeting.close();
    }

    await page.clock.fastForward(25 * minute + 1_000);
    await row.waitFor({ state: "hidden" });
    await widget.getByRole("listitem").first().getByText(en["wall.next.free"], { exact: true }).waitFor();
    await widget.getByText(following, { exact: true }).waitFor();
    await shot("meeting-ended");
    await page.clock.fastForward(30 * minute);
    const current = widget.getByRole("listitem").first();
    await current.getByText(following, { exact: true }).waitFor();
    await current.getByText(en["day.now"], { exact: true }).waitFor();
    await shot("next-meeting-started");
  },
  "wall-refresh": async (page, shot) => {
    await showsThreva(page);
    await page.clock.install();
    const desk = page.locator('[data-wall-source="desk"]');
    const ready = (source: string) => page.locator(`[data-wall-source="${source}"][data-state="ready"]`);
    await page.goto(new URL("?view=wall", page.url()).href);
    await Promise.all(["desk", "studio", "myDay"].map(source => ready(source).waitFor()));
    await shot("all-sources");
    const path = "**/api/desk";
    let blocked = 0;
    await page.route(path, async route => {
      blocked++;
      await route.abort("failed");
    });
    const poll = async () => {
      await Promise.all([
        page.waitForEvent("requestfailed", request => new URL(request.url()).pathname === "/api/desk"),
        page.waitForResponse(response => new URL(response.url()).pathname === "/api/desk/studio" && response.ok()),
        page.waitForResponse(response => new URL(response.url()).pathname === "/api/desk/my-day" && response.ok()),
        page.clock.fastForward(15_000),
      ]);
      await desk.getByText("Desk unavailable", { exact: true }).waitFor();
      await ready("studio").waitFor();
      await ready("myDay").waitFor();
    };
    await poll();
    await poll();
    if (blocked !== 2) throw new Error(`Expected two blocked Desk reads, saw ${blocked}.`);
    await shot("desk-offline");
    await page.unroute(path);
    await page.clock.fastForward(15_000);
    await ready("desk").waitFor();
    await shot("recovered");
    await page.getByRole("button", { name: "Hide", exact: true }).click();
    if (await desk.count()) throw new Error("Hidden Wall retained its data.");
    const fresh = page.waitForRequest(request => new URL(request.url()).pathname === "/api/desk");
    await page.getByRole("button", { name: "Reveal", exact: true }).click();
    await fresh;
    await ready("desk").waitFor();
  },
  "wall-now": async (page, shot) => {
    await showsThreva(page);
    const at = Date.now();
    await page.clock.install({ time: at });
    let snapshot = wallDay(at, { kind: "manual", id: "invite" });
    await page.context().route("**/api/desk/my-day", route => route.fulfill({ json: snapshot }));
    await page.goto(new URL("?view=wall", page.url()).href);
    const now = page.getByRole("region", { name: en["wall.panel.now"], exact: true });
    const title = (name: string) => now.getByRole("heading", { level: 3, name, exact: true });
    await title(FIRST_CHOICE).waitFor();
    await shot("chosen");
    const [task] = await Promise.all([
      page.waitForEvent("popup"),
      now.getByRole("link", { name: FIRST_CHOICE, exact: true }).press("Enter"),
    ]);
    try {
      await task.getByRole("heading", { name: FIRST_CHOICE, exact: true }).waitFor({ timeout: 5000 });
      await shot("task-detail", { fullPage: false }, task);
    } finally {
      await task.close();
    }
    snapshot = wallDay(at, { kind: "manual", id: "review" }, 2);
    await page.clock.fastForward(POLL_MS);
    await title(LONG_CHOICE).waitFor();
    await now.getByText(CHOICE_CONTEXT, { exact: true }).waitFor();
    for (const [width, height] of [[1280, 720], [1920, 1080], [375, 800]] as const) {
      await page.setViewportSize({ width, height });
      const fits = await title(LONG_CHOICE).evaluate(heading => {
        const panel = heading.closest("section");
        return panel && panel.scrollWidth <= panel.clientWidth && heading.scrollWidth <= heading.clientWidth;
      });
      if (!fits) throw new Error(`The chosen title overflows Now at ${width}px.`);
      if (width >= 1280 && await now.evaluate(panel => panel.getBoundingClientRect().bottom > innerHeight)) throw new Error(`Now is taller than the screen at ${width}px.`);
      await shot(`long-title-${width}`);
    }

    snapshot = wallDay(at, { kind: "automatic" }, 3);
    await page.clock.fastForward(POLL_MS);
    await now.getByText(en["wall.now.suggested"], { exact: true }).waitFor();
    await title(FIRST_CHOICE).waitFor();
    await shot("cleared");

    snapshot = wallDay(at, { kind: "manual", id: "missing" }, 4);
    await page.clock.fastForward(POLL_MS);
    await now.getByText(en["wall.now.unavailable"], { exact: true }).waitFor();
    if (await now.getByRole("heading", { level: 3 }).count()) throw new Error("An unresolved choice left a title in Now.");
    await shot("unresolved");
  },
  search: async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const bar = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    const word = `Zephyr${Date.now()}`;
    const note = `${word} is the workshop code`;
    await bar.fill(`note ${note}`);
    await bar.press("Enter");
    const created = page.waitForResponse(response => response.url().endsWith("/api/desk/create") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Keep", exact: true }).click();
    const creation = await created;
    if (!creation.ok()) throw new Error(`Note capture refused: ${await creation.text()}`);
    await bar.waitFor();
    await bar.fill(word);
    await page.getByRole("option", { name: `Search for ${word}` }).click();
    await page.getByRole("button", { name: note, exact: true }).click();
    await page.getByRole("button", { name: "Close result", exact: true }).waitFor();
    await page.locator(".bar1 .bar-note-text").getByText(note, { exact: true }).waitFor();
    await shot("opened-note");
    const absent = `Absent${Date.now()}`;
    await bar.fill(absent);
    await page.getByRole("option", { name: `Search for ${absent}` }).click();
    await page.getByText("Nothing matched.", { exact: true }).waitFor();
    if (await bar.inputValue() !== absent) throw new Error("Search cleared the words after an empty result.");
    await shot("no-matches");
  },
  day: async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    await shot("day");
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: desk.items.filter(item => !item.interrupt?.reason) } });
    });
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const question = page.locator(".card .sub").filter({ hasText: "What goes into next year's budget?" });
    for (let skipped = 0; !(await question.isVisible()) && skipped < 30; skipped += 1) {
      await page.getByRole("button", { name: "Not now", exact: true }).click();
    }
    await question.waitFor();
    const noOldView = async () => {
      for (const name of ["Talk it through", "Continue the conversation", "Discuss", "Sparring", "Think now", "Grill me"]) {
        if (await page.getByText(name, { exact: true }).isVisible()) throw new Error(`Retired Studio control is visible: ${name}`);
      }
      if (await page.locator(".studio.card").count()) throw new Error("The retired Studio open view is mounted.");
    };
    await noOldView();
    await page.getByRole("textbox", { name: "Your answer", exact: true }).waitFor();
    await shot("studio-note-wide");
    await page.setViewportSize({ width: 650, height: 900 });
    await shot("studio-note-narrow");
    await page.getByRole("button", { name: "Open the desk", exact: true }).click();
    await page.locator('[data-desk="middle"]').waitFor();
    await noOldView();
    await shot("studio-desk");
    await page.getByRole("button", { name: "Back to the cards", exact: true }).click();
    await question.waitFor();
    await noOldView();
    const answer = "Day card answer: one hire now, the second in summer.";
    await page.getByRole("textbox", { name: "Your answer", exact: true }).fill(answer);
    const response = page.waitForResponse(r => r.url().endsWith("/api/desk/studio/act") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const act = await response;
    if (!act.ok()) throw new Error(`Day card respond refused: ${await act.text()}`);
    await question.waitFor({ state: "hidden" });
    await noOldView();
    await shot("studio-answer-saved");
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("button", { name: "What goes into next year's budget?", exact: true }).click();
    await page.locator(".thread-main").getByText(answer, { exact: false }).waitFor();
    await shot("studio-topic-page");
    await page.getByRole("button", { name: "Open the desk", exact: true }).click();
    await page.locator('[data-desk="middle"]').waitFor();
    await noOldView();
    await page.getByRole("button", { name: "Back to Everything", exact: true }).click();
    await page.locator(".thread-main").getByText(answer, { exact: false }).waitFor();
    await noOldView();
    await shot("studio-topic-page-return");
  },
  desk: async (page, shot) => {
    await showsThreva(page);
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("button", { name: "What goes into next year's budget?", exact: true }).click();
    await page.getByRole("button", { name: "Open the desk", exact: true }).click();
    const notes = page.getByRole("complementary", { name: "The assistant's notes", exact: true });
    const parked = notes.getByRole("button").first();
    await parked.click();
    const opened = page.locator('[data-desk-opened="right"]');
    await opened.getByRole("textbox").waitFor();
    await page.waitForFunction(() => document.querySelector('[data-desk-opened="right"]')?.getAttribute("data-placed") === "true");
    const checkLayout = async (stacked: boolean) => {
      const a = await parked.boundingBox();
      const b = await opened.boundingBox();
      const middle = await page.locator('[data-desk="middle"]').boundingBox();
      if (!a || !b || !middle) throw new Error("A desk card has no rendered box.");
      if (stacked) {
        if (b.y < a.y + a.height || Math.abs(b.width - a.width) > 2) throw new Error("The narrow card does not open below its parked card at zone width.");
      } else if (Math.abs(a.y - b.y) > 2 || b.x < middle.x + middle.width - 2) throw new Error("The opened card is not level with its parked card outside the middle.");
    };
    await checkLayout(false);
    await opened.getByText("Details", { exact: true }).click();
    await opened.getByText("Trigger: Sample thread", { exact: true }).waitFor();
    await shot("note-wide");
    await page.setViewportSize({ width: 900, height: 900 });
    await page.waitForFunction(() => {
      const card = document.querySelector('[data-desk-opened="right"]')?.getBoundingClientRect();
      const note = document.querySelector(".desk-notes button")?.getBoundingClientRect();
      return !!card && !!note && card.top >= note.bottom - 1 && Math.abs(card.width - note.width) <= 2;
    });
    await checkLayout(true);
    await shot("note-stacked");
    await page.keyboard.press("Escape");
    await opened.waitFor({ state: "detached" });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await parked.click();
    await opened.getByRole("textbox").fill("One hire now, the second in summer.");
    const response = page.waitForResponse(r => r.url().endsWith("/api/desk/studio/act") && r.request().method() === "POST");
    await opened.getByRole("textbox").press("Enter");
    const act = await response;
    if (!act.ok()) throw new Error(`Studio respond refused: ${await act.text()}`);
    await opened.waitFor({ state: "detached" });
    await page.locator('[data-desk="middle"]').getByText("One hire now, the second in summer.", { exact: false }).waitFor();
    await shot("answer-saved");
    const material = page.getByRole("complementary", { name: "Material", exact: true }).getByRole("button").first();
    await material.click();
    await page.locator('[data-desk-opened="left"]').getByText("Ada Lovelace", { exact: true }).waitFor();
    await shot("material-wide");
    await page.locator('[data-desk-opened="left"]').getByRole("button", { name: "Put back", exact: true }).click();
  },
  topic: async (page, shot) => {
    await showsThreva(page);
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("button", { name: "What is the March offsite for?", exact: true }).click();
    const draftUrl = new URL("/api/desk/studio/offsite-in-march/draft", page.url()).href;
    const read = await page.request.get(draftUrl);
    if (!read.ok()) throw new Error(`The topic's draft could not be read: ${await read.text()}`);
    const draft = await read.json() as { text: string; revision: string };
    const saved = await page.request.put(draftUrl, { data: { text: `Two days to plan the year. No talks.\n\n${draft.text}`, revision: draft.revision, requestId: crypto.randomUUID() } });
    if (!saved.ok()) throw new Error(`The topic's draft could not be saved: ${await saved.text()}`);
    const revision = (await saved.json() as { revision: string }).revision;
    await page.getByRole("button", { name: "Open the desk", exact: true }).click();
    await page.locator('[data-desk="middle"]').waitFor();
    const act = async (name: string, button: string): Promise<{ act?: string; draftRevision?: string }> => {
      const posted = page.waitForResponse(r => r.url().endsWith("/api/desk/studio/act") && r.request().method() === "POST");
      await page.getByRole("button", { name: button, exact: true }).click();
      const response = await posted;
      if (!response.ok()) throw new Error(`${name} refused: ${await response.text()}`);
      return response.request().postDataJSON() as { act?: string; draftRevision?: string };
    };
    await page.locator('[data-desk-menu="true"] summary').click();
    const park = await act("Park", "Park");
    if (park.act !== "park" || park.draftRevision !== revision) throw new Error(`The park did not carry the draft revision Threva read: ${JSON.stringify(park)}`);
    await page.getByRole("button", { name: "Take it up again", exact: true }).waitFor();
    await shot("topic-parked");
    const unpark = await act("Take it up again", "Take it up again");
    if (unpark.act !== "unpark") throw new Error(`The take-up did not send unpark: ${JSON.stringify(unpark)}`);
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await page.getByRole("radio", { name: "Dropped", exact: true }).check();
    await page.getByLabel("Why it is dropped", { exact: true }).fill("The offsite plans itself this year.");
    const close = await act("Close the topic", "Close the topic");
    if (close.act !== "close" || close.draftRevision !== revision) throw new Error(`The close did not carry the draft revision Threva read: ${JSON.stringify(close)}`);
    await page.locator('[data-desk-outcome="dropped"]').waitFor();
    await page.getByText("The offsite plans itself this year.", { exact: false }).waitFor();
    await shot("topic-closed");
  },
  notes: async (page, shot) => {
    const response = await page.request.get(new URL("/api/desk/studio", page.url()).href);
    if (!response.ok()) throw new Error(`Studio refused: ${await response.text()}`);
    const data = await response.json() as StudioList;
    const source = data.studio?.active.find(topic => topic.slug === "budget-next-year");
    const open = source?.derived?.notes.open ?? [];
    const kept = source?.derived?.notes.kept ?? [];
    if (open.length === 0 && kept.length === 0) throw new Error("Cortex did not serve notes for the sample budget topic. Use a fresh dev stack.");
    await page.reload({ waitUntil: "networkidle" });
    await showsThreva(page);
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("button", { name: "What goes into next year's budget?", exact: true }).click();
    const margin = page.locator(".thread-margin-note");
    const keptLines = page.locator(".thread-entry.thread-kept");
    if (open.length > 0) await margin.first().waitFor();
    if (kept.length > 0) await keptLines.first().waitFor();
    if (await margin.count() !== open.length) throw new Error(`The margin shows ${await margin.count()} notes, Cortex serves ${open.length} open.`);
    for (const note of open) await margin.getByText(note.text, { exact: false }).first().waitFor();
    if (await keptLines.count() !== kept.length) throw new Error(`The page shows ${await keptLines.count()} kept notes, Cortex serves ${kept.length}.`);
    for (const note of kept) await keptLines.getByText(note.text, { exact: false }).first().waitFor();
    const served = [...open, ...kept];
    const hidden = source?.notes.filter(note => !served.some(entry => entry.at === note.at)) ?? [];
    for (const note of hidden) {
      if (await page.getByText(note.text, { exact: false }).count() > 0) throw new Error(`A note Cortex leaves out is on the page: ${note.text}`);
    }
    await shot("served-notes-page");
    await page.getByRole("button", { name: "Open the desk", exact: true }).click();
    await page.setViewportSize({ width: 1920, height: 1080 });
    const rail = page.getByRole("complementary", { name: "The assistant's notes", exact: true });
    await rail.locator("button[data-desk-card]").first().waitFor();
    if (await rail.locator("button[data-desk-card]").count() !== open.length + kept.length) throw new Error("The desk notes rail does not show exactly the notes Cortex serves.");
    await shot("served-notes-desk");
  },
  week: async (page, shot) => {
    await showsThreva(page);
    const response = await page.request.get(new URL("/api/desk/my-day", page.url()).href);
    let outline = await response.json() as import("../src/ui/api/types").MyDayOutline;
    const change = async (command: Record<string, unknown>) => {
      const result = await page.request.post(new URL("/api/desk/my-day", page.url()).href, { data: { date: outline.date, requestId: crypto.randomUUID(), command: { ...command, revision: outline.revision } } });
      if (!result.ok()) throw new Error(`Week fixture refused: ${await result.text()}`);
      outline = (await result.json() as { view: import("../src/ui/api/types").MyDayOutline }).view;
    };
    await change({ op: "outline-add", parent: "area:work", title: "Prepare the week review" });
    const row = outline.outline.children.flatMap(area => area.children).find(row => row.title === "Prepare the week review");
    if (!row) throw new Error("Week fixture row was not created.");
    await change({ op: "outline-edit", id: row.id, details: { title: row.title, weight: row.weight, note: "Week review notes", ordering: row.ordering, focus: false, dueDate: outline.date, context: "", effort: 1, estimateMinutes: null }, yes: false });
    await switchView(page, "Week");
    await loaded(page, "Loading your week…");
    if (await page.locator("[data-week-date]").count() !== 7) throw new Error("Week does not show seven columns.");
    await page.getByText("Day six planning", { exact: false }).waitFor();
    await page.getByText("Day seven review", { exact: false }).waitFor();
    await page.getByRole("button", { name: /Prepare the week review/ }).waitFor();
    await shot("week-wide");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot("week-narrow-start", { fullPage: false });
    await page.locator(".week-scroll").evaluate(element => { element.scrollLeft = element.scrollWidth; });
    const scroll = await page.evaluate(() => {
      const grid = document.querySelector(".week-scroll");
      const header = document.querySelector("header")?.getBoundingClientRect();
      const navigation = document.querySelector(".view-switch")?.getBoundingClientRect();
      return { x: window.scrollX, width: window.innerWidth, body: document.body.scrollWidth, grid: grid?.scrollLeft, header: header && { x: header.x, y: header.y, right: header.right }, navigation: navigation && { x: navigation.x, y: navigation.y, right: navigation.right } };
    });
    if (scroll.x !== 0 || scroll.body > scroll.width || !scroll.grid || !scroll.header || !scroll.navigation || scroll.header.x < 0 || scroll.header.y < 0 || scroll.header.right > scroll.width || scroll.navigation.x < 0 || scroll.navigation.y < 0 || scroll.navigation.right > scroll.width) throw new Error(`Week scroll escaped its strip: ${JSON.stringify(scroll)}`);
    await shot("week-narrow-end", { fullPage: false });
    await page.locator(".week-scroll").evaluate(element => { element.scrollLeft = 0; });
    await page.getByRole("button", { name: /Prepare the week review/ }).click();
    await page.getByRole("heading", { name: "Prepare the week review", exact: true }).waitFor();
    await shot("week-row-page");
    await page.route("**/api/desk/my-day", route => route.fulfill({ status: 503, json: { error: "Synthetic outline unavailable" } }));
    await switchView(page, "Week");
    await page.getByRole("alert").filter({ hasText: "Your outline could not be read." }).waitFor();
    await page.getByText("Day seven review", { exact: false }).waitFor();
    await shot("week-outline-unavailable");
    await page.unroute("**/api/desk/my-day");
    await page.route("**/api/desk", route => route.fulfill({ status: 503, json: { error: "Synthetic Desk unavailable" } }));
    await page.reload({ waitUntil: "networkidle" });
    await switchView(page, "Week");
    await page.getByRole("alert").filter({ hasText: "The Desk could not be read." }).waitFor();
    await page.getByRole("button", { name: /Prepare the week review/ }).waitFor();
    await shot("week-desk-unavailable");
  },
  earlier: async (page, shot) => {
    await showsThreva(page);
    const url = `https://example.com/${"a".repeat(100)}`;
    const words = "A normal line with several ordinary words that has to wrap between them and never inside one.";
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      const now = Date.now();
      const midnight = new Date(now).setHours(0, 0, 0, 0);
      const entry = (key: string, at: number, message: string) => ({ key, title: message, message, at, ok: true });
      await route.fulfill({
        response,
        json: {
          ...desk,
          today: [{ key: "earlier-fixture", at: now - 60_000, end: now + 30 * 60_000, title: "Earlier fixture meeting", kind: "meeting" }],
          myDay: desk.myDay && { ...desk.myDay, wins: [{ taskId: "block-empty", title: "" }] },
          autonomy: { ...desk.autonomy, done: [entry("block-url", midnight, url), entry("block-words", midnight + 1, words), entry("row-url", now, url)] },
        },
      });
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const grid = await page.locator(".daygrid").boundingBox();
    const column = await page.locator(".daygrid > aside.rail").boundingBox();
    if (!grid || !column) throw new Error("The Day column has no rendered box.");
    const edge = Math.min(grid.x + grid.width, column.x + column.width) + 0.5;
    for (const selector of [".earlier", ".happened"]) {
      const box = page.locator(selector).first();
      const cell = box.locator(".line .what").filter({ hasText: url });
      const outer = await box.boundingBox();
      const inner = await cell.boundingBox();
      if (!outer || !inner) throw new Error(`${selector} has no rendered box.`);
      const overflow = await cell.evaluate(el => el.scrollWidth - el.clientWidth);
      if (outer.x + outer.width > edge) throw new Error(`${selector} runs past the right edge of the Day column.`);
      if (overflow > 0 || inner.x + inner.width > Math.min(outer.x + outer.width + 0.5, edge)) throw new Error(`The unbroken string runs past the right edge of ${selector}.`);
    }
    const lines = await page.locator(".earlier .line").evaluateAll(found => found.map(line => ({ text: line.textContent, what: line.querySelector(".what")?.textContent, height: line.getBoundingClientRect().height, one: parseFloat(getComputedStyle(line).lineHeight), overflow: line.scrollWidth - line.clientWidth })));
    const long = lines.find(line => line.what === url);
    const empty = lines.find(line => line.text === "");
    if (!long || !empty) throw new Error("The Earlier today block is missing its fixture lines.");
    if (!Number.isFinite(empty.one)) throw new Error("The Earlier today line height has no pixel value, so line heights cannot be checked.");
    if (long.height < 2 * empty.one) throw new Error("The unbroken string did not wrap onto further lines.");
    if (Math.abs(empty.height - empty.one) > 1 || empty.overflow > 0) throw new Error(`An empty line is ${empty.height}px high, not one line of ${empty.one}px.`);
    await shot("earlier-wraps");
  },
  tana: async (page, shot) => {
    await showsThreva(page);
    const syncedAt = new Date().toISOString();
    const url = "https://app.tana.inc/?nodeid=verifyTanaNode";
    const title = "Call the printer (Tana fixture)";
    let due = "";
    const tanaRow = (): OutlineRow => ({ id: "ext:tana:verifyTanaNode", title, weight: 50, ordering: "parallel", children: [], note: "Ask about the **proof** for the flyer.", dueDate: due, external: { source: "tana", url, syncedAt } });
    await page.route("**/api/desk/my-day", async route => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      const day = await response.json() as MyDayOutline;
      due = day.date;
      const work = day.outline.children.find(area => area.id === "area:work") ?? day.outline.children.at(0);
      if (!work) throw new Error("The stack's outline has no area to put the Tana fixture in.");
      work.children.push({ id: "ext-group:tana", title: "From Tana", weight: 50, ordering: "parallel", children: [tanaRow()], external: { source: "tana", syncedAt } });
      await route.fulfill({ response, json: day });
    });
    const read = await page.request.get(new URL("/api/desk/my-day", page.url()).href);
    due = (await read.json() as MyDayOutline).date;
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      const date = desk.myDay?.date ?? due;
      await route.fulfill({ response, json: { ...desk, items: [], mailSweeps: [], mailDigests: [], myDay: { ...desk.myDay, phase: "started", date, items: [{ task: tanaRow(), areaTitle: "Work" }] } } });
    });
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const card = page.locator(".card").filter({ hasText: title });
    for (let skipped = 0; !(await card.isVisible()) && skipped < 30; skipped += 1) {
      await page.getByRole("button", { name: "Not now", exact: true }).click();
    }
    await card.waitFor();
    await card.locator(".source-mark").getByText("Tana", { exact: true }).waitFor();
    const cardLink = card.getByRole("link", { name: "Open in Tana", exact: true });
    if (await cardLink.getAttribute("href") !== url) throw new Error("The Day card's Open in Tana link does not point at the row's url.");
    await shot("day-tana-card");
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("button", { name: "From Tana", exact: true }).click();
    const row = page.locator('[data-row="ext:tana:verifyTanaNode"]');
    await row.locator(".source-mark").getByText("Tana", { exact: true }).waitFor();
    if (await row.getByRole("link", { name: "Open in Tana", exact: true }).getAttribute("href") !== url) throw new Error("The Everything row's Open in Tana link does not point at the row's url.");
    await shot("everything-tana-row");
    await row.getByRole("button", { name: `Change the time of ${title}`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: `Time of ${title}`, exact: true });
    await dialog.getByText("The due date is set in Tana.", { exact: true }).waitFor();
    await shot("everything-tana-time");
    await page.keyboard.press("Escape");
    await row.getByRole("button", { name: title, exact: true }).click();
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
    await page.getByText("The title and note are set in Tana. Change them there.", { exact: true }).waitFor();
    if (await page.locator(".note-page").count() !== 0) throw new Error("A Tana row's page offers the note editor.");
    await shot("everything-tana-page");
    await switchView(page, "Week");
    await loaded(page, "Loading your week…");
    const item = page.locator(".week-item").filter({ hasText: title }).first();
    await item.locator(".source-mark").getByText("Tana", { exact: true }).waitFor();
    await shot("week-tana");
  },
  everything: async (page, shot) => {
    await showsThreva(page);
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await shot("everything");
    await switchView(page, "Day");
    await shot("back-to-day");
  },
  "shape-day": async (page, shot) => {
    await showsThreva(page);
    const stamp = Date.now();
    const titles = [`Draft the agenda ${stamp}`, `Book the venue ${stamp}`];
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    for (const title of titles) {
      await page.getByRole("textbox", { name: "Add to Work", exact: true }).fill(title);
      const added = page.waitForResponse(r => r.url().endsWith("/api/desk/my-day") && r.request().method() === "POST");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      if (!(await added).ok()) throw new Error(`Adding the task refused: ${await (await added).text()}`);
      await page.getByRole("button", { name: title, exact: true }).waitFor();
    }
    await shot("everything-tasks-added");
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: [], mailSweeps: [], mailDigests: [] } });
    });
    await switchView(page, "Day");
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const queue = page.getByRole("region", { name: "Cards" });
    const proposal = queue.locator(".card").filter({ hasText: "Your proposed day" });
    for (let skipped = 0; !(await proposal.isVisible()) && skipped < 30; skipped += 1) await queue.getByRole("button", { name: "Not now", exact: true }).click();
    await proposal.waitFor().catch(() => { throw new Error("No proposed day: the stack's day is already started or closed. Use a fresh stack."); });
    const listed = proposal.locator("ol.day-proposal > li");
    const command = async (name: string, click: () => Promise<void>): Promise<Record<string, unknown>> => {
      const posted = page.waitForResponse(r => r.url().endsWith("/api/desk/my-day") && r.request().method() === "POST");
      const refreshed = page.waitForResponse(r => r.url().endsWith("/api/desk") && r.request().method() === "GET");
      await click();
      const response = await posted;
      if (!response.ok()) throw new Error(`${name} refused: ${await response.text()}`);
      await refreshed;
      return (response.request().postDataJSON() as { command: Record<string, unknown> }).command;
    };
    const fresh = await command("Fresh proposal", () => proposal.getByRole("button", { name: "Fresh proposal", exact: true }).click());
    if (fresh.op !== "propose") throw new Error(`Fresh proposal sent ${JSON.stringify(fresh)}`);
    for (const title of titles) await listed.filter({ hasText: title }).waitFor();
    if (await listed.count() < 2) throw new Error(`The proposed day lists ${await listed.count()} tasks, not the two added.`);
    await shot("day-proposed");
    const limit = proposal.getByText(/^Up to \d+ tasks? today$/);
    const capOf = async () => Number((await limit.textContent())?.match(/\d+/)?.[0]);
    const usual = await capOf();
    while (await capOf() > 1) {
      const before = await capOf();
      const less = await command("Fewer tasks", () => proposal.getByRole("button", { name: "Fewer tasks", exact: true }).click());
      if (less.op !== "cap" || less.cap !== before - 1) throw new Error(`Fewer tasks sent ${JSON.stringify(less)} at ${before}`);
      await proposal.getByText(before - 1 === 1 ? "Up to 1 task today" : `Up to ${before - 1} tasks today`, { exact: true }).waitFor();
    }
    if (!(await proposal.getByRole("button", { name: "Fewer tasks", exact: true }).isDisabled())) throw new Error("Fewer tasks is enabled at a limit of 1.");
    if (await listed.count() !== 1) throw new Error(`At a limit of 1 the card lists ${await listed.count()} tasks.`);
    await proposal.getByText(`Your usual limit is ${usual}.`, { exact: true }).waitFor();
    await shot("day-limit-one");
    const kept = (await listed.first().locator("span").first().textContent()) ?? "";
    await listed.first().getByRole("button", { name: "Swap", exact: true }).click();
    const choices = proposal.locator(".day-alternates button");
    await choices.first().waitFor().catch(() => { throw new Error("Swap lists no alternate although a second task is out of the day."); });
    await shot("day-swap-open");
    const alternateTitle = await choices.first().textContent();
    const swapped = await command("Swap", () => choices.first().click());
    if (swapped.op !== "draft" || !Array.isArray(swapped.ids) || swapped.ids.length !== 1) throw new Error(`Swap sent ${JSON.stringify(swapped)}`);
    await proposal.locator(".day-alternates").waitFor({ state: "hidden" });
    await listed.first().getByText(alternateTitle ?? "", { exact: false }).waitFor();
    if (((await listed.first().locator("span").first().textContent()) ?? "") === kept) throw new Error("The swapped task is still listed.");
    await shot("day-swapped");
    const reset = await command("Use my usual limit", () => proposal.getByRole("button", { name: "Use my usual limit", exact: true }).click());
    if (reset.op !== "reset-caps") throw new Error(`Use my usual limit sent ${JSON.stringify(reset)}`);
    await proposal.getByText(`Up to ${usual} tasks today`, { exact: true }).waitFor();
    if (await proposal.getByRole("button", { name: "Use my usual limit", exact: true }).count() !== 0) throw new Error("Use my usual limit still shows after the reset.");
    await shot("day-usual-limit");
  },
  "start-day": async (page, shot) => {
    await showsThreva(page);
    const title = `Plan the workshop ${Date.now()}`;
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    await page.getByRole("textbox", { name: "Add to Work", exact: true }).fill(title);
    const added = page.waitForResponse(r => r.url().endsWith("/api/desk/my-day") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    if (!(await added).ok()) throw new Error(`Adding the task refused: ${await (await added).text()}`);
    await page.getByRole("button", { name: title, exact: true }).waitFor();
    await shot("everything-task-added");
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: [], mailSweeps: [], mailDigests: [] } });
    });
    await switchView(page, "Day");
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const queue = page.getByRole("region", { name: "Cards" });
    const toFront = async (card: ReturnType<Page["locator"]>) => {
      for (let skipped = 0; !(await card.isVisible()) && skipped < 30; skipped += 1) await queue.getByRole("button", { name: "Not now", exact: true }).click();
      await card.waitFor();
    };
    const proposal = queue.locator(".card").filter({ hasText: "Your proposed day" });
    await toFront(proposal).catch(() => { throw new Error("No proposed day: the stack's day is already started or closed. Use a fresh stack."); });
    if (await proposal.getByRole("button", { name: "Done", exact: true }).count() !== 0) throw new Error("The proposed day offers Done.");
    const listed = await proposal.locator("li").count();
    if (listed === 0) throw new Error("The proposed day lists no task.");
    await shot("day-proposed");
    const command = async (name: string, click: () => Promise<void>): Promise<Record<string, unknown>> => {
      const posted = page.waitForResponse(r => r.url().endsWith("/api/desk/my-day") && r.request().method() === "POST");
      await click();
      const response = await posted;
      if (!response.ok()) throw new Error(`${name} refused: ${await response.text()}`);
      return (response.request().postDataJSON() as { command: Record<string, unknown> }).command;
    };
    const start = await command("Start the day", () => proposal.getByRole("button", { name: "Start the day", exact: true }).click());
    if (start.op !== "start" || !Array.isArray(start.ids) || start.ids.length !== listed) throw new Error(`Start the day sent ${JSON.stringify(start)}`);
    await proposal.waitFor({ state: "hidden" });
    const task = queue.locator(".card").filter({ has: page.getByRole("button", { name: "Not today", exact: true }) }).first();
    await toFront(task);
    await task.getByRole("button", { name: "Done", exact: true }).waitFor();
    const taskTitle = (await task.locator(".q").textContent()) ?? "";
    await shot("day-started");
    const defer = await command("Not today", () => task.getByRole("button", { name: "Not today", exact: true }).click());
    if (defer.op !== "defer" || typeof defer.id !== "string") throw new Error(`Not today sent ${JSON.stringify(defer)}`);
    const undoLine = queue.locator(".toast").filter({ hasText: `${taskTitle} is set aside.` });
    await undoLine.waitFor();
    await shot("day-set-aside");
    const undo = await command("Undo", () => undoLine.getByRole("button", { name: "Undo", exact: true }).click());
    if (undo.op !== "undo" || typeof undo.receipt !== "string") throw new Error(`Undo sent ${JSON.stringify(undo)}`);
    await undoLine.waitFor({ state: "hidden" });
    await toFront(queue.locator(".card").filter({ hasText: taskTitle }).filter({ has: page.getByRole("button", { name: "Done", exact: true }) }));
    await shot("day-undone");
    const close = queue.locator(".card").filter({ hasText: "That is today's list." });
    await toFront(close);
    await close.getByRole("button", { name: "Done for today", exact: true }).waitFor();
    await shot("day-close-card");
  },
  "work-now": async (page, shot) => {
    await showsThreva(page);
    const stamp = Date.now();
    const titles = [`Sketch the poster ${stamp}`, `Answer the survey ${stamp}`];
    await switchView(page, "Everything");
    await loaded(page, "Loading your outline…");
    await page.getByRole("button", { name: "Work", exact: true }).click();
    for (const title of titles) {
      await page.getByRole("textbox", { name: "Add to Work", exact: true }).fill(title);
      const added = page.waitForResponse(r => r.url().endsWith("/api/desk/my-day") && r.request().method() === "POST");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      if (!(await added).ok()) throw new Error(`Adding the task refused: ${await (await added).text()}`);
      await page.getByRole("button", { name: title, exact: true }).waitFor();
    }
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: [], mailSweeps: [], mailDigests: [] } });
    });
    await switchView(page, "Day");
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const queue = page.getByRole("region", { name: "Cards" });
    const front = queue.locator(".card").first();
    const command = async (name: string, click: () => Promise<void>): Promise<Record<string, unknown>> => {
      const posted = page.waitForResponse(r => r.url().endsWith("/api/desk/my-day") && r.request().method() === "POST");
      const desk = page.waitForResponse(r => r.url().endsWith("/api/desk") && r.request().method() === "GET");
      const myDay = page.waitForResponse(r => r.url().endsWith("/api/desk/my-day") && r.request().method() === "GET");
      await click();
      const response = await posted;
      if (!response.ok()) throw new Error(`${name} refused: ${await response.text()}`);
      await Promise.all([desk, myDay]);
      return (response.request().postDataJSON() as { command: Record<string, unknown> }).command;
    };
    const toFront = async (card: ReturnType<Page["locator"]>) => {
      for (let skipped = 0; !(await card.isVisible()) && skipped < 30; skipped += 1) await queue.getByRole("button", { name: "Not now", exact: true }).click();
      await card.waitFor();
    };
    const task = queue.locator(".card").filter({ has: page.getByRole("button", { name: "Not today", exact: true }) });
    const proposal = queue.locator(".card").filter({ hasText: "Your proposed day" });
    await toFront(proposal.or(task.first()));
    if (await proposal.isVisible()) {
      const fresh = await command("Fresh proposal", () => proposal.getByRole("button", { name: "Fresh proposal", exact: true }).click());
      if (fresh.op !== "propose") throw new Error(`Fresh proposal sent ${JSON.stringify(fresh)}`);
      await shot("day-proposed");
      const start = await command("Start the day", () => proposal.getByRole("button", { name: "Start the day", exact: true }).click());
      if (start.op !== "start") throw new Error(`Start the day sent ${JSON.stringify(start)}`);
      await proposal.waitFor({ state: "hidden" });
    }
    await toFront(task.first());
    const first = (await front.locator(".q").textContent()) ?? "";
    await shot("day-pick");
    await queue.getByRole("button", { name: "Not now", exact: true }).click();
    const second = front.filter({ has: page.getByRole("button", { name: "Work on this now", exact: true }) });
    await second.waitFor().catch(() => { throw new Error("The second task card offers no Work on this now: the day holds one task, or the my-day read failed."); });
    const chosen = (await second.locator(".q").textContent()) ?? "";
    if (chosen === first) throw new Error("Not now left the same task in front.");
    await shot("day-second-task");
    const select = await command("Work on this now", () => second.getByRole("button", { name: "Work on this now", exact: true }).click());
    if (select.op !== "select" || typeof select.id !== "string" || typeof select.revision !== "number") throw new Error(`Work on this now sent ${JSON.stringify(select)}`);
    const choice = front.filter({ hasText: chosen }).filter({ hasText: "Your choice" });
    await choice.waitFor().catch(() => { throw new Error(`${chosen} is not first with Your choice after the refresh.`); });
    await choice.getByRole("button", { name: "Use the suggestion", exact: true }).waitFor();
    await shot("day-your-choice");
    const reset = await command("Use the suggestion", () => choice.getByRole("button", { name: "Use the suggestion", exact: true }).click());
    if (reset.op !== "select" || reset.id !== null) throw new Error(`Use the suggestion sent ${JSON.stringify(reset)}`);
    await queue.getByText("Your choice", { exact: false }).waitFor({ state: "hidden" });
    await toFront(task.first());
    await shot("day-suggestion-back");
  },
  conversation: async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const question = `What is two plus two? Answer in one short sentence. (${Date.now()})`;
    const bar = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    await bar.fill(question);
    const asked = page.waitForResponse(r => r.url().endsWith("/api/conversations/asks") && r.request().method() === "POST");
    await page.getByRole("option", { name: `Ask the assistant: “${question}”`, exact: true }).click();
    const ask = await asked;
    if (!ask.ok()) throw new Error(`The ask was refused: ${await ask.text()}`);
    await page.getByText("The conversation has started.", { exact: true }).waitFor();
    if (await page.getByText("The assistant answers in the Studio.", { exact: false }).count()) throw new Error("The started state still sends the user to the Studio.");
    await shot("started");
    await page.getByRole("button", { name: "Open the conversation", exact: true }).click();
    const screen = page.getByRole("region", { name: "Conversation", exact: true });
    await screen.getByRole("heading", { level: 2 }).waitFor();
    if (await page.locator(".wrap-body").isVisible()) throw new Error("The conversation screen did not replace the view.");
    const answers = screen.locator(".conversation-msg.assistant:not(.live)");
    const failures = screen.locator(".conversation-msg.failed");
    const answered = async (count: number) => {
      await answers.nth(count - 1).or(failures.first()).waitFor({ timeout: 240_000 });
      if (await failures.count()) throw new Error(`The assistant did not answer: ${await failures.first().textContent()}`);
    };
    await screen.locator(".conversation-msg.you").filter({ hasText: question }).waitFor();
    await answered(1);
    await shot("first-answer");
    const follow = "Thanks, one more question: what is three plus three?";
    await screen.getByRole("textbox", { name: "Message", exact: true }).fill(follow);
    const posted = page.waitForResponse(r => /\/api\/conversations\/[^/]+\/inputs$/.test(r.url()) && r.request().method() === "POST");
    await screen.getByRole("button", { name: "Send", exact: true }).click();
    const input = await posted;
    if (!input.ok()) throw new Error(`The message was refused: ${await input.text()}`);
    const body = input.request().postDataJSON() as { inputId?: unknown; mode?: unknown };
    if (typeof body.inputId !== "string" || !/^[0-9a-f-]{36}$/.test(body.inputId) || body.mode !== "queue") throw new Error(`The message sent ${JSON.stringify(body)}`);
    if (await screen.getByRole("textbox", { name: "Message", exact: true }).inputValue() !== "") throw new Error("The box kept the sent message.");
    await screen.locator(".conversation-msg.you").filter({ hasText: follow }).waitFor();
    await shot("sent");
    await answered(2);
    await shot("second-answer", { fullPage: true });
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("group", { name: "View" }).waitFor();
    await shot("back");
  },
  "conversation-stream": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const question = `Write about 300 words on why rivers meander, in four short paragraphs. (${Date.now()})`;
    const bar = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    await bar.fill(question);
    const asked = page.waitForResponse(r => r.url().endsWith("/api/conversations/asks") && r.request().method() === "POST");
    await page.getByRole("option", { name: `Ask the assistant: “${question}”`, exact: true }).click();
    const ask = await asked;
    if (!ask.ok()) throw new Error(`The ask was refused: ${await ask.text()}`);
    const streamed = page.waitForResponse(r => /\/api\/conversations\/[^/]+\/stream$/.test(r.url()));
    await page.getByRole("button", { name: "Open the conversation", exact: true }).click();
    const stream = await streamed;
    if (stream.status() !== 200) throw new Error(`The stream route answered ${stream.status()}.`);
    if (!(stream.headers()["content-type"] ?? "").startsWith("text/event-stream")) throw new Error(`The stream route sent ${stream.headers()["content-type"] ?? "no content type"}.`);
    const screen = page.getByRole("region", { name: "Conversation", exact: true });
    await screen.getByRole("heading", { level: 2 }).waitFor();
    const failures = screen.locator(".conversation-msg.failed");
    const live = screen.locator(".conversation-msg.live");
    const saved = screen.locator(".conversation-msg.assistant:not(.live)");
    await screen.getByRole("status").filter({ hasText: / is working$/ }).or(live).waitFor({ timeout: 240_000 });
    await shot("working");
    const writing = live.locator(".conversation-answer").filter({ hasText: /\S/ });
    await writing.or(saved.first()).or(failures.first()).waitFor({ timeout: 240_000 });
    if (await failures.count()) throw new Error(`The assistant did not answer: ${await failures.first().textContent()}`);
    if (!(await writing.count())) throw new Error("The saved answer arrived without live text before it.");
    const label = await live.getByText(/, answering…$/).textContent();
    const partial = (await live.locator(".conversation-answer").textContent()) ?? "";
    if (!label || !partial.trim()) throw new Error("The live answer shows no label or no text.");
    await shot("answering");
    await saved.first().or(failures.first()).waitFor({ timeout: 240_000 });
    if (await failures.count()) throw new Error(`The assistant did not answer: ${await failures.first().textContent()}`);
    await live.waitFor({ state: "detached" });
    const answer = (await saved.first().locator(".conversation-answer").textContent()) ?? "";
    if (answer.length < partial.length) throw new Error("The saved answer is shorter than the live text it replaced.");
    if (await saved.count() !== 1) throw new Error(`${await saved.count()} saved answers show for one question.`);
    await shot("saved", { fullPage: true });
  },
  "conversations-list": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const word = `Quokka${Date.now()}`;
    const question = `${word}: what is two plus two? Answer in one short sentence.`;
    const bar = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    await bar.fill(question);
    const asked = page.waitForResponse(r => r.url().endsWith("/api/conversations/asks") && r.request().method() === "POST");
    await page.getByRole("option", { name: `Ask the assistant: “${question}”`, exact: true }).click();
    const ask = await asked;
    if (!ask.ok()) throw new Error(`The ask was refused: ${await ask.text()}`);
    const { conversation } = await ask.json() as { conversation: { id: string; title: string } };
    await page.getByText("The conversation has started.", { exact: true }).waitFor();
    await switchView(page, "Conversations");
    const list = page.getByRole("region", { name: "Conversations", exact: true });
    await loaded(page, "Loading your conversations…");
    await shot("current");
    const searched = page.waitForResponse(r => r.url().includes("/api/conversations/overview") && new URL(r.url()).searchParams.get("q") === word);
    await list.getByRole("searchbox", { name: "Search conversations", exact: true }).fill(word);
    const search = await searched;
    if (!search.ok()) throw new Error(`The search was refused: ${await search.text()}`);
    const row = list.locator(`.conversations-row[data-conversation="${conversation.id}"]`);
    await row.waitFor();
    if (await list.locator(".conversations-row").count() !== 1) throw new Error(`Searching for ${word} did not narrow the list to the new conversation.`);
    await shot("found");
    const screen = page.getByRole("region", { name: "Conversation", exact: true });
    const organize = async (label: "Archive" | "Restore", state: "archived" | "current") => {
      await row.click();
      await screen.getByRole("heading", { level: 2, name: conversation.title }).waitFor();
      const patched = page.waitForResponse(r => r.url().endsWith(`/api/conversations/${encodeURIComponent(conversation.id)}`) && r.request().method() === "PATCH");
      await screen.getByRole("button", { name: label, exact: true }).click();
      const change = await patched;
      if (!change.ok()) throw new Error(`${label} was refused: ${await change.text()}`);
      if (JSON.stringify(change.request().postDataJSON()) !== JSON.stringify({ state })) throw new Error(`${label} sent ${change.request().postData() ?? ""}`);
      await screen.getByRole("button", { name: label === "Archive" ? "Restore" : "Archive", exact: true }).waitFor();
      await shot(`${state}-screen`);
      await screen.getByRole("button", { name: "Back", exact: true }).click();
      if (await list.getByRole("searchbox", { name: "Search conversations", exact: true }).inputValue() !== word) throw new Error("Back lost the search.");
    };
    await organize("Archive", "archived");
    await row.waitFor({ state: "detached" });
    await list.getByText("No conversation matches.", { exact: true }).waitFor();
    await shot("gone-from-current");
    await list.getByRole("button", { name: "Archived", exact: true }).click();
    await row.waitFor();
    await shot("under-archived");
    await organize("Restore", "current");
    await row.waitFor({ state: "detached" });
    await list.getByRole("button", { name: "Current", exact: true }).click();
    await row.waitFor();
    await shot("restored");
  },
  "conversations-markdown": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const word = `Wombat${Date.now()}`;
    const question = `${word}: reply with exactly this line and nothing else: **Plan** for \`today\`, see [the docs](https://example.com)`;
    const bar = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    await bar.fill(question);
    const asked = page.waitForResponse(r => r.url().endsWith("/api/conversations/asks") && r.request().method() === "POST");
    await page.getByRole("option", { name: `Ask the assistant: “${question}”`, exact: true }).click();
    const ask = await asked;
    if (!ask.ok()) throw new Error(`The ask was refused: ${await ask.text()}`);
    const { conversation } = await ask.json() as { conversation: { id: string } };
    await page.getByRole("button", { name: "Open the conversation", exact: true }).click();
    const screen = page.getByRole("region", { name: "Conversation", exact: true });
    const failures = screen.locator(".conversation-msg.failed");
    await screen.locator(".conversation-msg.assistant:not(.live)").first().or(failures.first()).waitFor({ timeout: 240_000 });
    if (await failures.count()) throw new Error(`The assistant did not answer: ${await failures.first().textContent()}`);
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await switchView(page, "Conversations");
    const list = page.getByRole("region", { name: "Conversations", exact: true });
    await loaded(page, "Loading your conversations…");
    const row = list.locator(`.conversations-row[data-conversation="${conversation.id}"]`);
    const line = row.locator(".conversations-line");
    const rendered = async (who: "assistant" | "you") => {
      await row.waitFor();
      const text = (await line.textContent()) ?? "";
      if ((who === "you") !== text.startsWith("You: ")) throw new Error(`The row shows the wrong line for the ${who}: ${text}`);
      if (/\*\*|\]\(|`/.test(text)) throw new Error(`The row shows raw markdown: ${text}`);
      if ((await line.locator("strong").textContent()) !== "Plan" || (await line.locator("code").textContent()) !== "today") throw new Error(`The row does not show Plan in bold and today as code: ${await line.innerHTML()}`);
      if (!text.includes("see the docs") || await row.locator("a").count()) throw new Error(`The link is not plain label text: ${await line.innerHTML()}`);
      const box = await line.boundingBox();
      if (!box || box.height > 30) throw new Error(`The line is not one line: ${JSON.stringify(box)}`);
    };
    await rendered("assistant");
    await shot("latest-answer");
    const searched = page.waitForResponse(r => r.url().includes("/api/conversations/overview") && new URL(r.url()).searchParams.get("q") === word);
    await list.getByRole("searchbox", { name: "Search conversations", exact: true }).fill(word);
    const search = await searched;
    if (!search.ok()) throw new Error(`The search was refused: ${await search.text()}`);
    await row.waitFor();
    await rendered("you");
    await shot("search-match");
  },
  "after-meeting": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: desk.items.filter(item => item.kind === "meeting-after") } });
    });
    await page.reload({ waitUntil: "networkidle" });
    const queue = page.getByRole("region", { name: "Cards" });
    const card = queue.locator(".card[data-item-key]", { has: page.getByText("Meeting over", { exact: true }) }).first();
    await card.waitFor();
    const key = await card.getAttribute("data-item-key");
    if (!key) throw new Error("The after-meeting card has no item key.");
    const dismissed = queue.locator(`[data-item-key=${JSON.stringify(key)}]`);
    await shot("before-dismiss");
    const posted = page.waitForResponse(response => response.url().endsWith("/api/desk/action") && response.request().method() === "POST");
    await card.getByRole("button", { name: "Nothing to note", exact: true }).click();
    const response = await posted;
    if (!response.ok()) throw new Error(`Dismiss refused: ${await response.text()}`);
    const action: unknown = response.request().postDataJSON();
    if (!action || typeof action !== "object" || !("action" in action) || action.action !== "meeting.dismiss" || !("key" in action) || action.key !== key) throw new Error("The dismissal did not target the visible after-meeting card.");
    await dismissed.waitFor({ state: "hidden" });
    const browser = page.context().browser();
    if (!browser) throw new Error("The journey requires a new browser context.");
    const second = await browser.newContext();
    try {
      const stored = await second.request.get(new URL("/api/desk", page.url()).href);
      if (!stored.ok()) throw new Error("The second browser could not read the Desk.");
      const desk = await stored.json() as DeskView;
      if (desk.items.some(item => item.key === key)) throw new Error("The dismissed card returned in a second browser.");
    } finally {
      await second.close();
    }
    await shot("dismissed");
  },
  "keep-in-mind": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: desk.items.filter(item => item.kind === "reminder" || !item.interrupt?.reason) } });
    });
    const bar = page.getByRole("textbox", { name: "Capture, or ask", exact: true });
    const keep = async (text: string) => {
      await bar.fill(text);
      await bar.press("Enter");
      const created = page.waitForResponse(response => response.url().endsWith("/api/desk/create") && response.request().method() === "POST");
      await page.getByRole("button", { name: "Keep", exact: true }).click();
      const creation = await created;
      if (!creation.ok()) throw new Error(`Keeping "${text}" refused: ${await creation.text()}`);
    };
    await keep("keep in mind probe note");
    await keep("remind me in 1 minute to probe reminder");
    const note = page.locator(".rail li").filter({ hasText: /probe note/i });
    await note.waitFor({ timeout: 20_000 });
    await shot("note-kept");
    const queue = page.getByRole("region", { name: "Cards" });
    const reminder = queue.locator(".card").filter({ hasText: /probe reminder/i });
    const due = Date.now() + 150_000;
    while (!(await reminder.isVisible())) {
      if (Date.now() > due) throw new Error("No reminder card within 150 s of keeping a one-minute reminder.");
      await page.waitForTimeout(5_000);
      for (let skipped = 0; !(await reminder.isVisible()) && skipped < 30 && await queue.getByRole("button", { name: "Not now", exact: true }).isVisible(); skipped += 1) {
        await queue.getByRole("button", { name: "Not now", exact: true }).click();
      }
    }
    await shot("reminder-due");
    const done = page.waitForResponse(response => response.url().endsWith("/api/desk/notes/done"));
    await reminder.getByRole("button", { name: "Done", exact: true }).click();
    if (!(await done).ok()) throw new Error(`Done on the reminder refused: ${await (await done).text()}`);
    await reminder.waitFor({ state: "detached", timeout: 20_000 });
    const putAway = note.getByRole("button", { name: /^Put away / });
    if (await putAway.count() !== 1) throw new Error("The kept note has no Put away button.");
    const away = page.waitForResponse(response => response.url().endsWith("/api/desk/notes/done"));
    await putAway.click();
    if (!(await away).ok()) throw new Error(`Put away refused: ${await (await away).text()}`);
    await note.waitFor({ state: "detached", timeout: 20_000 });
    await shot("both-away");
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    await page.waitForTimeout(1_000);
    if (await note.count() !== 0) throw new Error("The note is back after a reload.");
    if (await queue.locator(".card").filter({ hasText: /probe reminder/i }).count() !== 0) throw new Error("The reminder card is back after a reload.");
    await shot("after-reload");
  },
  "mail-handoff": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    let name = "the assistant";
    let mailTitle = "";
    let result: DeskView["items"][number] | null = null;
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      name = desk.assistantName ?? name;
      const mail = desk.items.find(item => item.kind === "mail");
      if (!mail) throw new Error("The stack lists no sample mail to hand over.");
      mailTitle = mail.title;
      const offered = { ...mail, interrupt: undefined, more: [...(mail.more ?? []).filter(a => a.id !== "mail.assistant"), { id: "mail.assistant", role: "secondary" as const, wired: true }] };
      await route.fulfill({ response, json: { ...desk, items: [result ?? offered], mailSweeps: [], mailDigests: [], mailRound: undefined } });
    });
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const queue = page.getByRole("region", { name: "Cards" });
    const card = queue.locator(".card").filter({ hasText: mailTitle }).first();
    await card.waitFor();
    await card.getByRole("group", { name: "What happens to this mail", exact: true }).getByRole("button", { name: `Hand to ${name}`, exact: true }).click();
    const panel = card.getByRole("group", { name: `Hand to ${name}`, exact: true });
    await panel.getByText(`${name} looks into this mail and drafts a reply. Nothing is sent.`, { exact: true }).waitFor();
    const instruction = "Find the March numbers.";
    await panel.getByRole("textbox", { name: `Your instruction for ${name}`, exact: true }).fill(instruction);
    await shot("hand-panel");
    const posted = page.waitForResponse(r => r.url().endsWith("/api/desk/mail") && r.request().method() === "POST");
    await panel.getByRole("button", { name: `Hand to ${name}`, exact: true }).click();
    const response = await posted;
    const sent: unknown = response.request().postDataJSON();
    const body = sent as { action?: unknown; requestId?: unknown; instruction?: unknown };
    if (body.action !== "assistant.hand" || typeof body.requestId !== "string" || !/^[0-9a-f]{32}$/.test(body.requestId) || body.instruction !== instruction) throw new Error(`The hand-off request is not what Cortex takes: ${JSON.stringify(sent)}`);
    const answer = await response.json() as { error?: string; message?: string };
    if (response.status() === 409) {
      await card.getByRole("alert").filter({ hasText: answer.error ?? "" }).waitFor();
      await panel.getByRole("button", { name: "Try again", exact: true }).waitFor();
      await shot("hand-refused");
    } else {
      if (!response.ok()) throw new Error(`Hand-off failed: ${response.status()} ${JSON.stringify(answer)}`);
      await page.getByText(answer.message ?? `Handed to ${name}.`).waitFor();
      await shot("handed");
    }
    result = {
      key: "assistant:probe-handoff",
      kind: "mail-handoff",
      source: "probe",
      area: null,
      urgency: "today",
      score: 60,
      title: `${name} drafted a reply: “${mailTitle}”`,
      why: "",
      actions: [{ id: "assistant.approve", role: "primary", wired: true }, { id: "assistant.edit", role: "secondary", wired: true }, { id: "assistant.discard", role: "secondary", wired: true }],
      detail: { summary: "", links: [] },
      handoff: { id: "probe-handoff", state: "ready", line: "", since: Date.now(), findings: ["The budget draft is in the shared folder.", "Ada needs an answer before Friday's call."], draft: "Hi Ada,\n\nThanks for the draft. I will go through it tomorrow morning and send you my notes before the call.\n\nBest" },
    };
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const handoff = queue.locator(".card").filter({ hasText: `From ${name}` }).first();
    await handoff.getByRole("button", { name: "Save as draft", exact: true }).waitFor();
    await shot("handoff-card");
    await handoff.getByRole("button", { name: "Edit", exact: true }).click();
    const edited = "Hi Ada, thanks. Friday works for me.";
    await handoff.getByRole("textbox", { name: "Your reply", exact: true }).fill(edited);
    await shot("handoff-edit");
    const drafted = page.waitForResponse(r => r.url().endsWith("/api/desk/mail") && r.request().method() === "POST");
    await handoff.getByRole("button", { name: "Save this draft", exact: true }).click();
    const draft = await drafted;
    const draftBody: unknown = draft.request().postDataJSON();
    if (JSON.stringify(draftBody) !== JSON.stringify({ action: "draft", key: "assistant:probe-handoff", body: edited })) throw new Error(`Save this draft sent ${JSON.stringify(draftBody)}`);
    const draftRefusal = await draft.json() as { error?: string };
    if (draft.status() !== 409 || draftRefusal.error !== "The Desk no longer knows this hand-off.") throw new Error(`Cortex did not route the edited draft to the hand-off: ${draft.status()} ${JSON.stringify(draftRefusal)}`);
    await handoff.getByRole("alert").filter({ hasText: draftRefusal.error }).waitFor();
    await shot("handoff-edit-refused");
    await handoff.getByRole("button", { name: "Cancel", exact: true }).click();
    const approved = page.waitForResponse(r => r.url().endsWith("/api/desk/mail") && r.request().method() === "POST");
    await handoff.getByRole("button", { name: "Save as draft", exact: true }).click();
    const approve = await approved;
    const approveBody: unknown = approve.request().postDataJSON();
    if (JSON.stringify(approveBody) !== JSON.stringify({ action: "assistant.approve", key: "assistant:probe-handoff" })) throw new Error(`Save as draft sent ${JSON.stringify(approveBody)}`);
    if (approve.ok()) throw new Error("Cortex accepted an approve for a hand-off it never made.");
    const refusal = await approve.json() as { error?: string };
    await handoff.getByRole("alert").filter({ hasText: refusal.error ?? "" }).waitFor();
    await shot("approve-refused");
  },
  settings: async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const today = page.getByRole("region", { name: "Today", exact: true });
    const meetings = ["Design review", "Budget call with Ada"];
    for (const title of meetings) await today.getByText(title, { exact: true }).first().waitFor();
    await shot("day-before");
    const account = page.getByRole("button", { name: "Account", exact: true });
    await account.click();
    await page.getByRole("group", { name: "Account", exact: true }).getByRole("button", { name: "About", exact: true }).waitFor();
    await shot("account-menu", { fullPage: false });
    await account.click();
    await openSettings(page);
    await shot("settings");
    const answered = async (method: string, path: string, click: () => Promise<void>) => {
      const reply = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === method);
      await click();
      const response = await reply;
      if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}: ${await response.text()}`);
      return response;
    };
    const sender = async (heading: string, path: string, address: string, label: string, name: string) => {
      const section = page.getByRole("region", { name: heading, exact: true });
      await section.getByRole("textbox", { name: "Address or @domain", exact: true }).fill(address);
      await section.getByRole("textbox", { name: "Name (optional)", exact: true }).fill(label);
      await answered("POST", path, () => section.getByRole("button", { name: "Add", exact: true }).click());
      const remove = section.getByRole("button", { name: `Remove ${address}`, exact: true });
      await remove.waitFor();
      if (await section.getByRole("textbox", { name: "Address or @domain", exact: true }).inputValue()) throw new Error("The address field did not clear after Add.");
      await shot(`${name}-added`);
      const removed = await answered("DELETE", path, () => remove.click());
      if (new URL(removed.url()).searchParams.get("address") !== address) throw new Error(`DELETE named ${removed.url()}`);
      await remove.waitFor({ state: "hidden" });
      await shot(`${name}-removed`);
    };
    await sender("VIPs", "/api/desk/vips", "probe@example.org", "Probe", "vip");
    await sender("Unimportant senders", "/api/desk/unimportant", "@probe.example", "", "unimportant");

    const calendars = page.getByRole("region", { name: "Calendars", exact: true });
    const sample = calendars.getByRole("checkbox", { name: /^Show .+ \(calendar\)$/ }).first();
    await sample.waitFor();
    if (!(await sample.isChecked())) throw new Error("The sample calendar is off before the journey switched it.");
    const off = await answered("PATCH", "/api/desk/calendars", () => sample.click());
    const sent = off.request().postDataJSON() as Record<string, unknown>;
    if (sent.enabled !== false || "color" in sent || "requestId" in sent) throw new Error(`Unexpected PATCH body ${JSON.stringify(sent)}`);
    await calendars.getByRole("checkbox", { name: /^Show .+ \(calendar\)$/, checked: false }).first().waitFor();
    await shot("calendar-off");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    for (const title of meetings) await today.getByText(title, { exact: true }).waitFor({ state: "hidden", timeout: 20_000 });
    await shot("day-without-calendar");

    await openSettings(page);
    await answered("PATCH", "/api/desk/calendars", () => calendars.getByRole("checkbox", { name: /^Show .+ \(calendar\)$/ }).first().click());
    await shot("calendar-on");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    for (const title of meetings) await today.getByText(title, { exact: true }).first().waitFor({ timeout: 20_000 });
    await shot("day-after");
  },
  interruptions: async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    await openSettings(page);
    const section = page.getByRole("region", { name: "Interruptions", exact: true });
    const reminder = section.getByRole("checkbox", { name: "A reminder is due", exact: true });
    await reminder.waitFor();
    if (!(await reminder.isChecked())) throw new Error("\"A reminder is due\" is off before the journey switched it.");
    await shot("interruptions");
    const answered = async (click: () => Promise<void>) => {
      const reply = page.waitForResponse(r => new URL(r.url()).pathname === "/api/desk/interruptions" && r.request().method() === "POST");
      await click();
      const response = await reply;
      if (!response.ok()) throw new Error(`POST /api/desk/interruptions answered ${response.status()}: ${await response.text()}`);
      const sent = response.request().postDataJSON() as Record<string, unknown>;
      return { sent, body: await response.json() as { message?: string } };
    };
    const off = await answered(() => reminder.click());
    if (JSON.stringify(off.sent) !== JSON.stringify({ code: "reminder.due", on: false })) throw new Error(`Unexpected POST body ${JSON.stringify(off.sent)}`);
    await section.getByRole("status").filter({ hasText: off.body.message ?? "" }).waitFor();
    if (await reminder.isChecked()) throw new Error("The switch is still on after Cortex switched it off.");
    await shot("reminder-off");
    await page.reload({ waitUntil: "networkidle" });
    await showsThreva(page);
    await openSettings(page);
    await reminder.waitFor();
    if (await reminder.isChecked()) throw new Error("\"A reminder is due\" is on again after a reload.");
    await shot("reminder-off-after-reload");
    const on = await answered(() => reminder.click());
    if (JSON.stringify(on.sent) !== JSON.stringify({ code: "reminder.due", on: true })) throw new Error(`Unexpected POST body ${JSON.stringify(on.sent)}`);
    if (!on.body.message?.includes("interrupts you from now on")) throw new Error(`Cortex answered ${JSON.stringify(on.body.message)}`);
    await section.getByRole("status").filter({ hasText: on.body.message }).waitFor();
    if (!(await reminder.isChecked())) throw new Error("The switch is off after Cortex switched it on.");
    await shot("reminder-on");
  },
  "mail-round": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: desk.items.map(item => ({ ...item, interrupt: undefined })) } });
    });
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    const queue = page.getByRole("region", { name: "Cards" });
    const round = queue.locator(".card").filter({ hasText: "Go through mail" });
    const pull = queue.getByRole("button", { name: /^Go through mail: \d+ left$/ });
    await pull.waitFor();
    await shot("then-line");
    await pull.click();
    await round.waitFor();
    await shot("round-card");
    const left = async () => Number(((await round.locator(".pill").first().textContent()) ?? "").replace(/\D/g, ""));
    const posted = async (path: string, click: () => Promise<void>) => {
      const reply = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === "POST");
      await click();
      const response = await reply;
      const sent = response.request().postDataJSON() as Record<string, unknown>;
      const answer = await response.json() as { error?: string; undo?: string; message?: string };
      if (!response.ok()) throw new Error(`POST ${path} answered ${response.status()}: ${answer.error ?? ""} for ${JSON.stringify(sent)}`);
      return { sent, answer };
    };
    const receipt = queue.locator(".toast").filter({ has: page.getByRole("button", { name: "Close", exact: true }) });
    let putBack = false;
    for (let step = 0; step < 20 && (await round.isVisible()); step += 1) {
      const before = await left();
      const put = round.getByRole("button", { name: "Put back", exact: true });
      const group = round.getByRole("button", { name: /^(Archive all|Let all go)$/ });
      if (!putBack && (await put.isVisible())) {
        putBack = true;
        const { sent, answer } = await posted("/api/desk/mail/round", () => put.click());
        if (sent.action !== "put-back" || typeof sent.roundId !== "string" || typeof sent.revision !== "number" || typeof sent.key !== "string" || !/^[0-9a-f]{32}$/.test(String(sent.requestId))) throw new Error(`Put back sent ${JSON.stringify(sent)}`);
        if (!answer.undo) throw new Error(`Put back came back without undo: ${JSON.stringify(answer)}`);
        await receipt.getByText(/^Put back\. Next round at .+\.$/).waitFor();
        await round.locator(".pill").getByText(`${before - 1} left`, { exact: true }).waitFor();
        await shot("put-back-receipt");
        const undone = await posted("/api/desk/mail/round", () => receipt.getByRole("button", { name: "Undo", exact: true }).click());
        if (undone.sent.action !== "undo" || undone.sent.token !== answer.undo || undone.sent.requestId === sent.requestId) throw new Error(`Undo sent ${JSON.stringify(undone.sent)}`);
        await receipt.getByText(/^(Back in this round\.|It stays first in the next round\.)$/).waitFor();
        await round.locator(".pill").getByText(`${before} left`, { exact: true }).waitFor();
        await shot("put-back-undone");
        continue;
      }
      if (await group.isVisible()) {
        await shot(`group-${step}`);
        await posted("/api/desk/mail", () => group.click());
      } else {
        await posted("/api/desk/mail", () => round.getByRole("group", { name: "What happens to this mail", exact: true }).getByRole("button", { name: "Archive", exact: true }).click());
      }
      await page.waitForFunction(({ count }) => {
        const card = Array.from(document.querySelectorAll(".card")).find(c => c.textContent.includes("Go through mail"));
        return !card || Number((card.querySelector(".pill")?.textContent ?? "").replace(/\D/g, "")) < count;
      }, { count: before });
    }
    if (!putBack) throw new Error("The round never showed a mail with Put back.");
    if (await round.isVisible()) throw new Error("The round still shows mail after archiving it all.");
    await page.locator(".whyline").getByText(/^Next round at /).waitFor();
    await shot("next-round");
  },
  ranking: async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    const queue = page.getByRole("region", { name: "Cards" });
    const card = queue.locator(".card").filter({ hasText: "Budget call with Ada" }).first();
    for (let skipped = 0; !(await card.isVisible()) && skipped < 30 && await queue.getByRole("button", { name: "Not now", exact: true }).isEnabled(); skipped += 1) {
      await queue.getByRole("button", { name: "Not now", exact: true }).click();
    }
    await card.waitFor();
    await shot("meeting-card");
    await card.getByRole("button", { name: "Ranking", exact: true }).click();
    const menu = card.getByRole("menu", { name: "Ranking", exact: true });
    await menu.waitFor();
    await shot("menu-open");
    const posted = page.waitForResponse(r => new URL(r.url()).pathname === "/api/desk/corrections" && r.request().method() === "POST");
    await menu.getByRole("menuitem", { name: "Less like this", exact: true }).click();
    const response = await posted;
    const sent = response.request().postDataJSON() as Record<string, unknown>;
    const answer = await response.json() as { message?: string; error?: string; corrections?: { kind: string; source: string; mode: string; label: string }[] };
    if (!response.ok()) throw new Error(`POST /api/desk/corrections answered ${response.status()}: ${answer.error ?? ""}`);
    if (JSON.stringify(sent) !== JSON.stringify({ kind: "meeting", source: "calendar", mode: "less" })) throw new Error(`Less like this sent ${JSON.stringify(sent)}`);
    if (!answer.message) throw new Error(`Cortex answered without a message: ${JSON.stringify(answer)}`);
    await queue.locator(".toast").getByText(answer.message, { exact: true }).waitFor();
    const label = answer.corrections?.find(c => c.kind === "meeting" && c.source === "calendar")?.label;
    if (!label) throw new Error(`Cortex's answer lists no meeting correction: ${JSON.stringify(answer)}`);
    const rail = page.locator("aside.rail");
    const row = rail.locator("li").filter({ hasText: `Less like this: ${label}` });
    await row.waitFor({ timeout: 20_000 });
    await rail.getByText("Ranking", { exact: true }).waitFor();
    await shot("corrected");
    const removed = page.waitForResponse(r => new URL(r.url()).pathname === "/api/desk/corrections" && r.request().method() === "DELETE");
    await row.getByRole("button", { name: `Undo Less like this for ${label}`, exact: true }).click();
    const undone = await removed;
    const query = new URL(undone.url()).searchParams;
    if (query.get("kind") !== "meeting" || query.get("source") !== "calendar") throw new Error(`Undo sent ${undone.url()}`);
    const undoAnswer = await undone.json() as { message?: string; error?: string };
    if (!undone.ok() || !undoAnswer.message) throw new Error(`Undo answered ${undone.status()}: ${JSON.stringify(undoAnswer)}`);
    await rail.getByRole("status").getByText(undoAnswer.message, { exact: true }).waitFor();
    await row.waitFor({ state: "detached", timeout: 20_000 });
    await shot("undone");
    await page.reload({ waitUntil: "networkidle" });
    await loaded(page, "Loading your cards…");
    await page.waitForTimeout(1_000);
    if (await rail.getByText("Ranking", { exact: true }).count() !== 0) throw new Error("The Ranking section is still in the rail after a reload.");
    await shot("after-reload");
  },
  "mail-moves": async (page, shot) => {
    await showsThreva(page);
    await loaded(page, "Loading your cards…");
    let showing = "";
    await page.route("**/api/desk", async route => {
      const response = await route.fetch();
      const desk = await response.json() as DeskView;
      await route.fulfill({ response, json: { ...desk, items: desk.items.filter(item => item.kind === "mail" && item.title.includes(showing)).map(item => ({ ...item, interrupt: undefined })), mailSweeps: [], mailDigests: [], mailRound: undefined } });
    });
    const queue = page.getByRole("region", { name: "Cards" });
    const receipt = queue.locator(".toast").filter({ has: page.getByRole("button", { name: "Close", exact: true }) });
    const show = async (title: string) => {
      showing = title;
      await page.reload({ waitUntil: "networkidle" });
      await loaded(page, "Loading your cards…");
      const card = queue.locator(".card").filter({ hasText: title }).first();
      await card.waitFor();
      return card;
    };
    const post = async (click: () => Promise<void>, expected: Record<string, unknown>) => {
      const posted = page.waitForResponse(r => r.url().endsWith("/api/desk/mail") && r.request().method() === "POST");
      await click();
      const response = await posted;
      const sent: unknown = response.request().postDataJSON();
      const answer = await response.json() as { message?: string; error?: string; undo?: string; block?: string };
      for (const [key, value] of Object.entries(expected)) {
        if ((sent as Record<string, unknown>)[key] !== value) throw new Error(`Expected ${JSON.stringify(expected)}, sent ${JSON.stringify(sent)}`);
      }
      if (!response.ok()) throw new Error(`Cortex refused ${JSON.stringify(sent)}: ${response.status()} ${answer.error ?? ""}`);
      return answer;
    };
    const moves = (card: ReturnType<typeof queue.locator>) => card.getByRole("group", { name: "What happens to this mail", exact: true });

    const invoice = await show("Invoice 1142");
    await shot("unimportant-card");
    const unimportant = await post(() => moves(invoice).getByRole("button", { name: "Unimportant sender", exact: true }).click(), { action: "unimportant" });
    if (!unimportant.undo) throw new Error(`Unimportant sender did not move the mail: ${JSON.stringify(unimportant)}`);
    await invoice.waitFor({ state: "hidden" });
    await queue.getByRole("button", { name: "Undo", exact: true }).waitFor();
    await shot("unimportant-receipt");

    const parcel = await show("Your parcel is waiting");
    await parcel.getByText("Looks suspicious", { exact: true }).waitFor();
    await moves(parcel).getByRole("button", { name: "Not phishing", exact: true }).click();
    await shot("trust-confirm");
    const trusted = await post(() => parcel.getByRole("button", { name: "Yes, it is not phishing", exact: true }).click(), { action: "not-phishing" });
    if (!trusted.undo) throw new Error(`Not phishing came back without undo: ${JSON.stringify(trusted)}`);
    await receipt.getByRole("button", { name: "Undo", exact: true }).waitFor();
    await shot("trust-receipt");
    const untrusted = await post(() => receipt.getByRole("button", { name: "Undo", exact: true }).click(), { action: "not-phishing.undo", trust: trusted.undo });
    if (untrusted.message) await receipt.getByText(untrusted.message).waitFor();
    await shot("trust-undone");

    const flagged = await show("Your parcel is waiting");
    const spam = await post(() => moves(flagged).getByRole("button", { name: "Spam", exact: true }).click(), { action: "move", target: "junk" });
    if (!spam.block || !spam.undo) throw new Error(`The Spam answer carries no block offer: ${JSON.stringify(spam)}`);
    const offer = receipt.getByRole("button", { name: `Also block ${spam.block}`, exact: true });
    await offer.waitFor();
    await shot("spam-receipt");
    await offer.click();
    const confirm = receipt.getByRole("button", { name: `Yes, block ${spam.block}`, exact: true });
    await confirm.waitFor();
    await shot("block-confirm");
    const blocked = await post(() => confirm.click(), { action: "block", move: spam.undo });
    await receipt.getByText(blocked.message ?? "Done.", { exact: true }).waitFor();
    await shot("blocked");
  },
} satisfies Record<string, Journey>;

export type JourneyName = keyof typeof journeys;

const OPT_IN = new Set<JourneyName>(["wall-live", "wall", "wall-refresh", "wall-privacy", "wall-attention", "wall-now", "wall-next", "after-meeting", "conversation", "conversation-stream", "conversations-list", "conversations-markdown", "interruptions", "keep-in-mind", "mail-handoff", "mail-moves", "mail-round", "ranking", "settings"]);

export interface VerifyArgs {
  url: string;
  out: string;
  names: JourneyName[];
}

const isJourney = (name: string): name is JourneyName => Object.hasOwn(journeys, name);

export function parseArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): { ok: true; value: VerifyArgs } | { ok: false; error: string } {
  let url: string | undefined;
  let out = env.THREVA_VERIFY_OUT ?? join(".verify", new Date().toISOString().replace(/[:.]/g, "-"));
  const names: JourneyName[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--url" || arg === "--out") {
      if (i + 1 >= argv.length) return { ok: false, error: `${arg} needs a value.` };
      const value = argv[i + 1] ?? "";
      if (arg === "--url") url = value;
      else out = value;
      i++;
    } else if (isJourney(arg)) names.push(arg);
    else return { ok: false, error: `Unknown journey "${arg}". Journeys: ${Object.keys(journeys).join(", ")}.` };
  }
  if (names.includes("wall-live")) {
    if (names.length !== 1 || !url || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/.test(url) ||
        !URL.canParse(url) || ["", "8767"].includes(new URL(url).port)) {
      return { ok: false, error: "Run wall-live alone with --url http://127.0.0.1:<isolated sample port>/ (excluding 8767)." };
    }
    if (env.THREVA_WALL_LIVE !== "legacy" && env.THREVA_WALL_LIVE !== "v1") {
      return { ok: false, error: "Set THREVA_WALL_LIVE to the expected sample stack capability (v1 or legacy)." };
    }
    url = new URL(url).href;
  }
  url ??= `http://127.0.0.1:${env.THREVA_DEV_PORT ?? "8790"}/`;
  return { ok: true, value: { url, out, names: names.length > 0 ? names : Object.keys(journeys).filter(isJourney).filter(name => !OPT_IN.has(name)) } };
}
