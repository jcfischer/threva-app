import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryClient } from "@desk/memory-client";
import type { DeskView } from "@desk/types";
import { Footer } from "../src/ui/day/footer";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { waitingDesk } from "./fixtures/waiting";

function render(desk: DeskView, locale: Locale = "en", stale = false) {
  return renderToStaticMarkup(<I18nProvider value={createI18n(locale)}>
    <Footer view={desk} client={createMemoryClient()} refresh={() => {}} defaultOpen stale={stale} />
  </I18nProvider>);
}

const rows = (html: string) => html.split(/<li>(?=<)/).slice(1);

test("every development card is listed once in the footer, and Delegated keeps only the agents' line", () => {
  const desk = waitingDesk();
  const html = render(desk);
  const listed = rows(html);
  expect(listed).toHaveLength(desk.items.length);
  for (const [i, card] of desk.items.entries()) expect(listed[i]).toContain(card.title);
  expect(html.match(/Pick a color/g)).toHaveLength(1);
  expect(html.match(/The export is blocked/g)).toHaveLength(1);
  expect(html.match(/Check invoices/g)).toHaveLength(2);
  expect(html).toContain("0 agents working, 3 waiting on you");
  expect(html).not.toContain("Waiting on you");
  expect(html.match(/<b>Delegated<\/b>/g)).toHaveLength(1);
  expect(render(desk, "de")).toContain("Entwicklung");
});

test("the lane warns when it lists fewer waiting cards than Cortex counts, and only then", () => {
  const missing = waitingDesk();
  missing.items.splice(1, 1);
  const warned = render(missing);
  expect(warned).toContain("Counts differ");
  expect(warned.match(/Counts differ/g)).toHaveLength(1);
  expect(render(missing, "de")).toContain("Die Zahlen stimmen nicht überein");
  const ordinary = waitingDesk();
  ordinary.items.pop();
  expect(render(ordinary)).not.toContain("Counts differ");
  expect(render(waitingDesk())).not.toContain("Counts differ");
  const more = waitingDesk();
  more.agents = { working: [], waiting: 1, line: "0 agents working, 1 waiting on you" };
  expect(render(more)).not.toContain("Counts differ");
});

test("every waiting card missing leaves the count and a warning without a lane toggle", () => {
  const desk = waitingDesk();
  desk.items = [];
  const html = render(desk);
  expect(html).toContain("3 waiting on you");
  expect(html).toContain("Counts differ");
  expect(html).not.toContain("development-toggle");
});

test("unhealthy sources and stale cards keep warnings alongside fresh details", () => {
  const desk = waitingDesk();
  desk.sources = [{ id: "vigil", ok: false }];
  desk.items[1] = { ...desk.items[1], freshness: "stale" };
  const html = render(desk);
  expect(html).toContain("Task details are out of date");
  expect(html).toContain("Task details are unavailable");
  expect(html).not.toContain("A ruling is needed.");
  expect(html).not.toContain("The import failed.");
  expect(html).toContain("The worker needs a working copy of the project.");
});

test("a stale Desk shows the warning once and hides the card details", () => {
  const html = render(waitingDesk(), "en", true);
  expect(html.match(/Task details are out of date/g)).toHaveLength(1);
  expect(rows(html)).toHaveLength(0);
  const noAgents = waitingDesk();
  delete noAgents.agents;
  const alone = render(noAgents, "en", true);
  expect(alone.match(/Task details are out of date/g)).toHaveLength(1);
});

test("with nothing waiting and no development cards there is no lane and no warning", () => {
  const desk = waitingDesk();
  desk.items = [];
  desk.agents = { working: [], waiting: 0, line: "0 agents working" };
  const html = render(desk);
  expect(html).not.toContain("development-toggle");
  expect(html).not.toContain("Counts differ");
});
