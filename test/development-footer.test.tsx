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
  expect(html).not.toContain("Counts differ");
  expect(html.match(/<b>Delegated<\/b>/g)).toHaveLength(1);
  expect(render(desk, "de")).toContain("Entwicklung");
});

test("the lane does not depend on the agents' count matching", () => {
  const desk = waitingDesk();
  desk.items.splice(1, 1);
  const html = render(desk);
  expect(rows(html)).toHaveLength(desk.items.length);
  expect(html).not.toContain("Counts differ");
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

test("a stale Desk shows the warning and hides the card details", () => {
  const html = render(waitingDesk(), "en", true);
  expect(html).toContain("Task details are out of date");
  expect(rows(html)).toHaveLength(0);
});

test("without development cards there is no lane and no empty list", () => {
  const desk = waitingDesk();
  desk.items = [];
  const html = render(desk);
  expect(html).not.toContain("development-toggle");
  expect(html).toContain("0 agents working, 3 waiting on you");
});
