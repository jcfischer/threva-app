import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryClient } from "@desk/memory-client";
import type { DeskView } from "@desk/types";
import { DevelopmentPage, developmentGroups } from "../src/ui/development/page";
import { Footer } from "../src/ui/day/footer";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { developmentItems } from "../src/ui/queue/order";
import { item, view } from "./fixtures/desk";
import { blockers } from "./fixtures/blocked";
import { waitingDesk } from "./fixtures/waiting";

function page(desk: DeskView, locale: Locale = "en", stale = false) {
  return renderToStaticMarkup(<I18nProvider value={createI18n(locale)}>
    <DevelopmentPage view={desk} client={createMemoryClient()} refresh={() => {}} stale={stale} />
  </I18nProvider>);
}

function footer(desk: DeskView, locale: Locale = "en") {
  return renderToStaticMarkup(<I18nProvider value={createI18n(locale)}>
    <Footer view={desk} client={createMemoryClient()} refresh={() => {}} onOpenDevelopment={() => {}} />
  </I18nProvider>);
}

const rows = (html: string) => html.split(/<li>(?=<)/).slice(1);

test("the page lists every development card once, waiting stops first, then decisions, then questions", () => {
  const desk = waitingDesk();
  desk.items.push(item({ key: "ask", kind: "grilling", title: "Synthetic question", source: "ranger" }));
  const html = page(desk);
  expect(rows(html)).toHaveLength(desk.items.length);
  for (const card of desk.items) expect(html).toContain(card.title);
  expect(html.match(/Pick a color/g)).toHaveLength(1);
  expect(html.match(/Synthetic question/g)).toHaveLength(1);
  expect(html.match(/Check invoices/g)).toHaveLength(2);
  const order = ["Stopped or escalated", "Decisions", "Questions"].map(heading => html.indexOf(heading));
  expect(order.every(at => at >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(html.indexOf("The export is blocked")).toBeLessThan(html.indexOf("Pick a color"));
  expect(html.indexOf("Pick a color")).toBeLessThan(html.indexOf("Synthetic question"));
  expect(page(desk, "de")).toContain("Gestoppt oder eskaliert");
});

test("a decision card keeps its choices and its action", () => {
  const desk = view({
    items: [item({
      key: "a",
      kind: "decision",
      title: "Which database?",
      actions: [{ id: "ranger.rule", role: "primary", wired: true }],
      explanation: { sentence: "The agent needs a database choice.", choices: [{ label: "SQLite", consequence: "Simple, local.", ruling: "Use SQLite." }] },
    })],
  });
  const html = page(desk);
  expect(html).toContain("Which database?");
  expect(html).toContain("SQLite");
  expect(html).toContain("Decide and tell the agent");
});

test("grouping keeps every card, and a card of another kind lands in Other", () => {
  const cards = [item({ key: "a", kind: "decision" }), item({ key: "b", kind: "mail" }), item({ key: "c", kind: "escalation" })];
  const groups = developmentGroups(cards);
  expect(groups.map(group => group.id)).toEqual(["waiting", "decisions", "other"]);
  expect(groups.flatMap(group => group.items)).toHaveLength(3);
});

test("the page warns when it lists fewer waiting cards than Cortex counts, and only then", () => {
  const missing = waitingDesk();
  missing.items.splice(1, 1);
  const warned = page(missing);
  expect(warned.match(/Counts differ/g)).toHaveLength(1);
  expect(page(missing, "de")).toContain("Die Zahlen stimmen nicht überein");
  const ordinary = waitingDesk();
  ordinary.items.pop();
  expect(page(ordinary)).not.toContain("Counts differ");
  expect(page(waitingDesk())).not.toContain("Counts differ");
  const empty = waitingDesk();
  empty.items = [];
  const html = page(empty);
  expect(html).toContain("Counts differ");
  expect(html).toContain("No development cards.");
});

test("unhealthy sources and stale cards keep warnings alongside fresh details", () => {
  const desk = waitingDesk();
  desk.sources = [{ id: "vigil", ok: false }];
  desk.items[1] = { ...desk.items[1], freshness: "stale" };
  const html = page(desk);
  expect(html).toContain("Task details are out of date");
  expect(html).toContain("Task details are unavailable");
  expect(html).not.toContain("A ruling is needed.");
  expect(html).not.toContain("The import failed.");
  expect(html).toContain("The worker needs a working copy of the project.");
});

test("a stale Desk shows the warning once and hides the card details", () => {
  const html = page(waitingDesk(), "en", true);
  expect(html.match(/Task details are out of date/g)).toHaveLength(1);
  expect(rows(html)).toHaveLength(0);
});

test("the Day footer has one line with the count that opens the page, and no card list", () => {
  const desk = waitingDesk();
  const html = footer(desk);
  expect(html).toContain("Development");
  expect(html).toContain(`${developmentItems(desk).length} cards`);
  expect(html).toMatch(/<button[^>]*class="slot"[^>]*><span><b>Development<\/b>/);
  for (const card of desk.items) expect(html).not.toContain(card.title);
  expect(rows(html)).toHaveLength(0);
  expect(footer(desk, "de")).toContain("Entwicklung");
  expect(footer(view({ items: [] }))).not.toContain("Development");
});

test("when Cortex counts waiting stops but none is listed, the footer still shows the line with the warning and opens the page", () => {
  const desk = waitingDesk();
  desk.items = [];
  const html = footer(desk);
  expect(html).toMatch(/<button[^>]*class="slot"[^>]*><span><b>Development<\/b>/);
  expect(html.match(/Counts differ/g)).toHaveLength(1);
  expect(footer(desk, "de")).toContain("Die Zahlen stimmen nicht überein");
  desk.agents = { working: [], waiting: 0, line: "0 agents working" };
  expect(footer(desk)).not.toContain("Development");
});

test("multiple blockers from one source keep their individual cards apart from decisions", () => {
  const desk = waitingDesk();
  desk.items.push(blockers.decision, item({ key: "second", kind: "agent-blocked", title: "Restore workspace", source: "ranger", urgency: "now" }));
  const groups = developmentGroups(developmentItems(desk));
  expect(groups[0]?.items.map(card => card.title)).toEqual(["The export is blocked by a setup problem.", "Restore workspace"]);
  expect(groups.find(group => group.id === "waiting")?.items).toContain(blockers.decision);
  expect(groups.flatMap(group => group.items)).toHaveLength(desk.items.length);
  const html = page(desk);
  expect(html).toContain("Blockers from ranger");
  expect(html).toContain("Restore workspace");
  expect(html).toContain("Pick a color");
});
