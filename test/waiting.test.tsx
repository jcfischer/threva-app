import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryClient } from "@desk/memory-client";
import type { DeskView } from "@desk/types";
import { Footer } from "../src/ui/day/footer";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { buildQueue, EMPTY_SESSION } from "../src/ui/queue/order";
import { waitingDesk } from "./fixtures/waiting";

function render(desk: DeskView, locale: Locale = "en") {
  return renderToStaticMarkup(<I18nProvider value={createI18n(locale)}>
    <Footer view={desk} client={createMemoryClient()} refresh={() => {}} defaultOpen
      queue={buildQueue(desk, null, EMPTY_SESSION, desk.generatedAt)} />
  </I18nProvider>);
}

test("zero working still exposes the three waiting cards, preserving distinct keys for matching titles", () => {
  const desk = waitingDesk();
  const html = render(desk);
  expect(html).toContain("Waiting on you");
  expect(html).toContain("The export is blocked");
  expect(html.match(/Check invoices/g)).toHaveLength(2);
  expect(html).not.toContain("Pick a color");
  expect(html).not.toContain("Counts differ");
  expect(render(desk, "de")).toContain("Wartet auf dich");
});

test("missing and ambiguous waiting keys cannot appear as complete coverage", () => {
  const desk = waitingDesk();
  desk.items.splice(1, 1);
  expect(render(desk)).toContain("Counts differ");
  desk.items.push(desk.items[0]);
  const html = render(desk);
  expect(html).toContain("Counts differ");
  expect(html).not.toContain("The export is blocked");
});

test("unhealthy sources and stale cards keep warnings alongside fresh details", () => {
  const desk = waitingDesk();
  desk.sources = [{ id: "vigil", ok: false }];
  desk.items[0] = { ...desk.items[0], freshness: "stale" };
  const html = render(desk);
  expect(html).toContain("Task details are out of date");
  expect(html).toContain("Task details are unavailable");
  expect(html).not.toContain("A ruling is needed.");
  expect(html).toContain("The import failed.");
});

for (const scenario of ["missing", "duplicate"] as const) {
  test(`only ${scenario} waiting keys leave a count and warning without an empty toggle`, () => {
    const desk = waitingDesk();
    desk.items = scenario === "missing" ? [] : [desk.items[0], desk.items[0]];
    const html = render(desk);
    expect(html).toContain("3 waiting on you");
    expect(html).toContain("Counts differ");
    expect(html).not.toContain("waiting-toggle");
    expect(html).not.toContain("waiting-list");
  });
}
