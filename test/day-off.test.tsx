import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { DayView } from "../src/ui/app";
import { dayOrder } from "../src/ui/queue/day-off";
import { buildQueue, EMPTY_SESSION, pin } from "../src/ui/queue/order";
import { sunday } from "./fixtures/day-off";
import { item } from "./fixtures/desk";
import { createMemoryClient } from "@desk/memory-client";

function dayCards(view: ReturnType<typeof sunday>, session = EMPTY_SESSION, showAll = false) {
  const order = dayOrder(view, session.pin);
  return buildQueue(view, null, session, view.generatedAt, null, order ? { order, showAll } : undefined);
}

function renderDay(view: ReturnType<typeof sunday>) {
  return renderToStaticMarkup(<I18nProvider value={createI18n("en")}><DayView
    client={createMemoryClient()} state={{ view, error: null, studio: null, refresh() {} }}
    now={view.generatedAt} session={EMPTY_SESSION} setSession={() => {}} /></I18nProvider>);
}

for (const phase of ["proposed", "started"] as const) {
  test(`day off in ${phase} shows the served order and does not lead with a stale prompt`, () => {
    const view = sunday(phase);
    const html = renderDay(view);
    expect(html).toContain("Submit renewal");
    expect(html.indexOf("Book tickets")).toBeLessThan(html.indexOf("Submit renewal"));
    expect(html.indexOf("Submit renewal")).toBeLessThan(html.indexOf("Visit family"));
    expect(html).toContain("21 set aside");
    expect(html).toContain("sample");
    const front = dayCards(view);
    expect(front[0]?.k).toBe(phase === "started" ? "d:pin" : "day:proposal");
    expect(front.some(row => row.k.startsWith("i:prompt"))).toBe(false);
    expect(front.some(row => row.k === "d:deadline")).toBe(false);
  });
}

test("a Day override restores all actionable cards and preserves unclassified and manually pinned entries", () => {
  const view = sunday();
  view.items.push(item({ kind: "reminder", key: "other" }));
  const queue = buildQueue(view, null, EMPTY_SESSION, view.generatedAt);
  expect(queue[0]?.k).toBe("i:prompt-0");
  const focused = dayCards(view, pin(EMPTY_SESSION, "i:prompt-2"));
  expect(focused.map(entry => entry.k)).toEqual(["i:prompt-2", "d:pin", "d:personal", "i:other", "day:close"]);
  const full = dayCards(view, EMPTY_SESSION, true);
  expect(full.map(row => row.k).sort()).toEqual(queue.map(row => row.k).sort());
  delete view.dayOff;
  expect(dayCards(view)).toEqual(queue);
});

test("a mismatched projection cannot hide a prompt after the plan advances", () => {
  const view = sunday();
  if (!view.dayOff || !view.myDay) throw new Error("Missing fixture");
  view.dayOff.date = "2026-12-12";
  const html = renderDay(view);
  expect(html).toContain("Day-off order is out of date");
  expect(html).toContain("Question 0");
  expect(html).not.toContain("21 set aside");
});

test("an ordinary mail round stays grouped while a set-aside item remains reachable", () => {
  const view = sunday();
  if (!view.dayOff || !view.myDay) throw new Error("Missing fixture");
  const mail = Array.from({ length: 43 }, (_, i) => item({ key: `mail-${i}`, kind: "mail" }));
  view.items.push(...mail);
  view.dayOff.primary.push(...mail.map(m => ({ kind: "item", key: m.key, reason: "unclassified" } as const)));
  view.mailRound = { due: true, id: "round", revision: 1, waiting: 0, groups: [], nextScheduledAt: "2026-12-13T16:00:00Z",
    unavailable: { mail: [], calendar: [] }, mails: mail.map(({ key, title }) => ({ key, subject: title, from: "Example" })) };
  const html = renderDay(view);
  expect(html).not.toContain('data-day-key="i:mail-42"');
  view.items.push(item({ key: "outside", kind: "mail" }));
  view.dayOff.primary.push({ key: "outside", kind: "item", reason: "unclassified" });
  expect(renderDay(view)).toContain('data-day-key="i:outside"');
  expect(dayCards(view).map(row => row.k)).toEqual(["d:pin", "d:personal", "r:round", "day:close"]);
});

test("a proposal stays intact at the first in-plan priority and live interruptions still lead", () => {
  const view = sunday("proposed");
  if (!view.dayOff || !view.myDay) throw new Error("Missing fixture");
  view.items.push(item({ key: "unknown", kind: "reminder" }));
  view.dayOff.primary.push({ kind: "item", key: "unknown", reason: "unclassified" });
  const cards = () => dayCards(view);
  const first = cards()[0];
  expect(first?.k).toBe("day:proposal");
  expect(first?.type === "proposal" && first.day).toBe(view.myDay);
  expect(cards()[1]?.k).toBe("i:unknown");
  view.items.push(item({ key: "urgent", kind: "mail", interrupt: { delivery: "pending", reason: { code: "mail.vip", target: "ada@example.org" } } }));
  expect(cards()[0]?.k).toBe("i:urgent");
});

for (const phase of ["proposed", "started"] as const) {
  test(`day-off preview explains the unchanged ${phase} plan and preserves urgent and unknown cards`, () => {
    const desk = sunday(phase);
    if (!desk.myDay || !desk.dayOff) throw new Error("Missing fixture");
    desk.myDay.items = [...desk.myDay.items, { task: { id: "routine", title: "Sort receipts" }, areaTitle: "Work" }];
    const routine = desk.dayOff.setAside[0];
    if (routine?.kind !== "task") throw new Error("Missing routine task");
    routine.inPlan = true;
    desk.items.push(item({ key: "urgent", kind: "reminder", urgency: "now" }), item({ key: "unknown", kind: "reminder" }));
    desk.dayOff.setAside.push({ kind: "item", key: "urgent", reason: "stale" }, { kind: "item", key: "unknown", reason: "unclassified" });
    const before = JSON.stringify(desk);
    expect(renderDay(desk).match(/Set aside in Day/g)).toHaveLength(phase === "proposed" ? 2 : 1);
    expect(JSON.stringify(desk)).toBe(before);
    const keys = dayCards(desk).map(row => row.k);
    expect(keys).toContain("i:urgent");
    expect(keys).toContain("i:unknown");
    expect(keys).not.toContain("i:prompt-0");
    expect(dayOrder(desk, "d:routine")?.primary[0]?.reason).toBe("pinned");
    delete desk.dayOff;
    expect(renderDay(desk)).toContain("No day-off order");
    expect(renderDay(desk)).not.toContain("Set aside in Day");
  });
}
