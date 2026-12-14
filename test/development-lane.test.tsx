import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
import type { DeskView } from "@desk/types";
import { DayView } from "../src/ui/app";
import { createI18n, I18nProvider, type Locale } from "../src/ui/i18n";
import { around } from "../src/ui/queue/around";
import { buildQueue, developmentEntries, EMPTY_SESSION } from "../src/ui/queue/order";
import { briefing } from "../src/ui/day/briefing";
import { item, NOW, view } from "./fixtures/desk";
import { mountDom, type MountedDom } from "./fixtures/dom";

const personal = [
  item({ key: "errand", kind: "reminder", attention: "action", title: "Book the synthetic venue", score: 1 }),
  item({ key: "later", kind: "sensor", title: "A synthetic sensor reading", score: 0 }),
];
const development = [
  item({ key: "ruling", kind: "decision", title: "Choose a synthetic format", score: 900, interrupt: { delivery: "pending", reason: { code: "mail.vip" } } }),
  item({ key: "failed", kind: "agent-failed", title: "Synthetic preview failed", score: 800 }),
  item({ key: "blocked", kind: "agent-blocked", title: "Synthetic export blocked", score: 700 }),
  item({ key: "asked", kind: "grilling", title: "Synthetic grilling", score: 600 }),
  item({ key: "escalated", kind: "escalation", title: "Synthetic escalation", score: 500 }),
];

let dom: MountedDom;
beforeEach(() => { dom = mountDom(); });
afterEach(async () => { await dom.cleanup(); });

async function mount(data: DeskView, locale: Locale = "en") {
  await act(async () => {
    dom.root.render(
      <I18nProvider value={createI18n(locale)}>
        <DayView client={createMemoryClient()} state={{ view: data, studio: null, error: null, refresh: () => {} }} session={EMPTY_SESSION} setSession={() => {}} now={NOW} />
      </I18nProvider>,
    );
  });
}

const lane = () => dom.container.querySelector<HTMLButtonElement>(".development-toggle");
const open = () => act(async () => { lane()?.click(); });

describe("development cards in the Day", () => {
  test("never lead, never appear in Then, and never count, while personal cards exist", async () => {
    const data = view({ items: [...development, ...personal] });
    const queue = buildQueue(data, null, EMPTY_SESSION, NOW);
    expect(queue.map(entry => entry.k)).toEqual(["i:errand", "i:later"]);
    expect(JSON.stringify(around(queue).then)).not.toContain("Synthetic");
    expect(briefing(data, queue, NOW).judgment?.key).toBe("i:errand");
    await mount(data);
    const cards = dom.container.querySelector(".cards")?.textContent ?? "";
    expect(cards).toContain("Book the synthetic venue");
    expect(cards).toContain("2 cards");
    for (const card of development) expect(cards).not.toContain(card.title);
    expect(cards).not.toContain("Choose a synthetic format");
  });

  test("with only development cards Day is empty and the lane holds all of them", async () => {
    const data = view({ items: development });
    expect(buildQueue(data, null, EMPTY_SESSION, NOW)).toEqual([]);
    expect(briefing(data, [], NOW).judgment).toBeUndefined();
    await mount(data);
    expect(dom.container.querySelector(".cards")?.textContent).toContain("No cards in this queue.");
    expect(lane()?.textContent).toContain("Development");
    expect(lane()?.textContent).toContain("5 cards");
    expect(lane()?.getAttribute("aria-expanded")).toBe("false");
    expect(dom.container.querySelector(".development-list")).toBeNull();
    await open();
    expect(lane()?.getAttribute("aria-expanded")).toBe("true");
    const rows = [...dom.container.querySelectorAll(".development-list > li")];
    expect(rows).toHaveLength(5);
    for (const card of development) expect(dom.container.querySelector(".development-list")?.textContent).toContain(card.title);
    expect(developmentEntries(data).map(entry => entry.k)).toEqual(development.map(card => `i:${card.key}`));
  });

  test("the lane is a button, hides again, and is named in German", async () => {
    await mount(view({ items: [development[0]] }), "de");
    expect(lane()?.tagName).toBe("BUTTON");
    expect(lane()?.textContent).toContain("Entwicklung");
    expect(lane()?.textContent).toContain("1 Karte");
    await open();
    expect(dom.container.querySelector(".development-list")).not.toBeNull();
    await open();
    expect(dom.container.querySelector(".development-list")).toBeNull();
  });

  test("without development cards there is no lane", async () => {
    await mount(view({ items: personal }));
    expect(lane()).toBeNull();
  });
});
