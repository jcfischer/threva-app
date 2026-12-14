import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { DayPick, DeskView, MyDayRead, TodayTask } from "@desk/types";
import { App } from "../src/ui/app";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { dayTaskOrder } from "../src/ui/queue/order";
import { DAY, NOW, seededApp, served, STARTED, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

const task = (id: string, title: string): TodayTask => ({ task: { id, title }, areaTitle: "Work" });
const ITEMS = [task("t1", "Write the report"), task("t2", "Call the bank"), task("t3", "Plan the offsite")];
const OUTLINE = { date: DAY, revision: 7, outline: { id: "root", title: "Everything", ordering: "parallel" as const, weight: 1, children: [] } };
const DESK: DeskView = view({ myDay: { ...STARTED, date: DAY, items: ITEMS } });
const STANDUP = { key: "e1", source: "cal", calendar: "Work", calendarId: "work", title: "Standup", at: NOW + 25 * 60_000, end: NOW + 40 * 60_000, availability: { status: "busy" as const, provenance: "test" } };
const item = (id: string) => ({ task: { id, title: id, weight: 1, effort: 1 as const, done: false }, areaId: "area:work", areaTitle: "Work", trace: "" }) as unknown as Extract<MyDayRead["now"]["next"], { item: unknown }>["item"];

type Now = MyDayRead["now"];
type Work = MyDayRead["work"];
const AUTO: Work = { confirmedIds: ["t1", "t2", "t3"], selection: { kind: "automatic" } };
const fit = (id: string): Now => ({ at: NOW, gap: { kind: "bounded", until: STANDUP.at, minutes: 25, event: STANDUP }, next: { kind: "fit", item: item(id), minutes: 25, reason: { code: "day.task-fits" } } });

function stack(first: { work?: Work; now: Now; revision?: number }, onSelect?: (id: string | null) => { work?: Work; now: Now; revision?: number } | { ok: false; message: string; status: number }) {
  const client = createMemoryClient();
  let current = first;
  seededApp(client, { desk: DESK });
  client.seed("myDay", () => ({ ok: true, data: served({ ...OUTLINE, revision: current.revision ?? 7 }, { work: current.work ?? AUTO, now: current.now }) }));
  client.seed("myDay.change", (_date, command) => {
    const next = command.op === "select" ? onSelect?.(command.id) : undefined;
    if (next && "ok" in next) return next;
    if (next) current = next;
    return { ok: true, data: { view: OUTLINE } };
  });
  return client;
}

const commands = (client: MemoryClient) => client.calls.filter(call => call.name === "myDay.change").map(call => call.args[1]);
const reads = (client: MemoryClient, name: string) => client.calls.filter(call => call.name === name).length;
const buttons = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll("button")).filter(button => button.textContent === text);
const queue = (container: HTMLElement) => container.querySelector('[aria-label="Cards"]')!;
const front = (container: HTMLElement) => queue(container).querySelector(".card")!;
const title = (container: HTMLElement) => front(container).querySelector(".q")?.textContent;
const lead = (container: HTMLElement) => front(container).querySelector(".lead")?.textContent ?? null;

async function click(scope: ParentNode, text: string): Promise<void> {
  const button = buttons(scope, text)[0];
  expect(button).toBeDefined();
  await act(async () => button?.click());
}

async function taskTitles(container: HTMLElement): Promise<string[]> {
  const seen: string[] = [];
  for (const _ of ITEMS) {
    seen.push(title(container) ?? "");
    await click(queue(container), "Esc Not now");
  }
  return seen;
}

const I18N = createI18n("en");

async function withApp(client: MemoryClient, run: (container: HTMLElement) => Promise<void>): Promise<void> {
  const dom = mountDom();
  try {
    await act(async () => dom.root.render(<I18nProvider value={I18N}><App client={client} /></I18nProvider>));
    await run(dom.container);
  } finally {
    await dom.cleanup();
  }
}

const pick = (work: Work, now: Now): DayPick => ({ date: DAY, revision: 7, work, now });

test("the queue order puts Cortex's pick or the user's choice first and keeps the served order behind it", () => {
  const ids = (order: ReturnType<typeof dayTaskOrder>) => order.map(entry => entry.task.task.id);
  expect(ids(dayTaskOrder(ITEMS, pick(AUTO, fit("t3"))))).toEqual(["t3", "t1", "t2"]);
  expect(dayTaskOrder(ITEMS, pick(AUTO, fit("t3")))[0]?.lead).toEqual({ kind: "suggested", reason: "day.task-fits", gap: fit("t3").gap });
  expect(ids(dayTaskOrder(ITEMS, pick({ ...AUTO, selection: { kind: "manual", id: "t2" } }, fit("t3"))))).toEqual(["t2", "t1", "t3"]);
  expect(dayTaskOrder(ITEMS, pick({ ...AUTO, selection: { kind: "manual", id: "t2" } }, fit("t3")))[0]?.lead).toEqual({ kind: "chosen", gap: fit("t3").gap });
  const none: Now = { at: NOW, gap: { kind: "busy", until: STANDUP.end, event: STANDUP, overlaps: [] }, next: { kind: "none", reason: { code: "day.calendar-busy" } } };
  expect(dayTaskOrder(ITEMS, pick(AUTO, none)).map(entry => [entry.task.task.id, entry.lead])).toEqual([["t1", null], ["t2", null], ["t3", null]]);
  expect(dayTaskOrder(ITEMS, null).map(entry => entry.lead)).toEqual([null, null, null]);
  expect(ids(dayTaskOrder(ITEMS, pick({ ...AUTO, selection: { kind: "manual", id: "gone" } }, fit("t3"))))).toEqual(["t1", "t2", "t3"]);
  const unavailable = dayTaskOrder(ITEMS, pick({ ...AUTO, selection: { kind: "unavailable", id: "gone", reason: "That task is done." } }, fit("t3")));
  expect(ids(unavailable)).toEqual(["t1", "t2", "t3"]);
  expect(unavailable.map(entry => entry.lead)).toEqual([{ kind: "unavailable", reason: "That task is done." }, null, null]);
});

test("a fitting pick is the first task card with the minutes before the next event and the catalog phrase; the rest keep the served order", () => withApp(stack({ now: fit("t2") }), async container => {
  expect(title(container)).toBe("Call the bank");
  expect(lead(container)).toBe("25 min before Standup · It fits the time you have.");
  expect(buttons(front(container), "Work on this now")).toEqual([]);
  expect(await taskTitles(container)).toEqual(["Call the bank", "Write the report", "Plan the offsite"]);
}));

test("an open calendar shows no gap line; an unknown one says so; an empty event title reads a private event", async () => {
  await withApp(stack({ now: { at: NOW, gap: { kind: "open", through: NOW + 3_600_000, asOf: NOW }, next: { kind: "normal", item: item("t1"), reason: { code: "day.first-task" } } } }), async container => {
    expect(lead(container)).toBe("It is first in your day.");
  });
  await withApp(stack({ now: { at: NOW, gap: { kind: "unknown", reasons: [{ code: "calendar.no-coverage" }] }, next: { kind: "unverified", item: item("t3"), reason: { code: "day.fit-unverified" } } } }), async container => {
    expect(title(container)).toBe("Plan the offsite");
    expect(lead(container)).toBe("Your calendar is not fully known · It is first in your day. Your calendar cannot show that it fits now.");
  });
  const blank = { ...STANDUP, title: " " };
  await withApp(stack({ now: { ...fit("t1"), gap: { kind: "bounded", until: blank.at, minutes: 25, event: blank } } }), async container => {
    expect(lead(container)).toBe("25 min before a private event · It fits the time you have.");
  });
});

test("a busy calendar gives no pick: the cards keep the served order with no pick line and each offers Work on this now", () => withApp(stack({ now: { at: NOW, gap: { kind: "busy", until: STANDUP.end, event: STANDUP, overlaps: [] }, next: { kind: "none", reason: { code: "day.calendar-busy" } } } }), async container => {
  expect(lead(container)).toBeNull();
  expect(buttons(front(container), "Work on this now")).toHaveLength(1);
  expect(await taskTitles(container)).toEqual(["Write the report", "Call the bank", "Plan the offsite"]);
}));

test("Work on this now sends select with the my-day revision; the chosen card comes first with Your choice, and Use the suggestion sends select null", async () => {
  const busy: Now = { at: NOW, gap: { kind: "busy", until: STANDUP.end, event: { ...STANDUP, title: "" }, overlaps: [] }, next: { kind: "none", reason: { code: "day.calendar-busy" } } };
  const client = stack({ now: fit("t2") }, id => id === null ? { now: fit("t2"), revision: 9 } : { work: { ...AUTO, selection: { kind: "manual", id } }, now: busy, revision: 8 });
  await withApp(client, async container => {
    await click(queue(container), "Esc Not now");
    expect(title(container)).toBe("Write the report");
    await click(front(container), "Work on this now");
    expect(commands(client)).toEqual([{ op: "select", revision: 7, id: "t1" }]);
    expect(title(container)).toBe("Write the report");
    expect(lead(container)).toBe(`a private event until ${I18N.time(new Date(STANDUP.end))} · Your choice`);
    expect(buttons(front(container), "Work on this now")).toEqual([]);
    await click(front(container), "Use the suggestion");
    expect(commands(client).at(-1)).toEqual({ op: "select", revision: 8, id: null });
  });
});

test("an unavailable choice shows Cortex's reason on the first task card with Use the suggestion", async () => {
  const client = stack({ work: { ...AUTO, selection: { kind: "unavailable", id: "gone", reason: "Your chosen task is no longer in today's list." } }, now: fit("t2") });
  await withApp(client, async container => {
    expect(title(container)).toBe("Write the report");
    expect(front(container).querySelector('[role="status"]')?.textContent).toBe("Your chosen task is no longer in today's list.");
    await click(front(container), "Use the suggestion");
    expect(commands(client)).toEqual([{ op: "select", revision: 7, id: null }]);
  });
});

test("a 409 on select shows Cortex's text as sent and reloads the desk and the my-day reply", async () => {
  const refusal = "Your day changed. Refresh before choosing a task.";
  const client = stack({ now: fit("t2") }, () => ({ ok: false, message: refusal, status: 409 }));
  await withApp(client, async container => {
    await click(queue(container), "Esc Not now");
    const before = { desk: reads(client, "desk"), myDay: reads(client, "myDay") };
    await click(front(container), "Work on this now");
    expect(front(container).querySelector('[role="alert"]')?.textContent).toBe(refusal);
    expect(reads(client, "desk")).toBe(before.desk + 1);
    expect(reads(client, "myDay")).toBe(before.myDay + 1);
  });
});

test("when the my-day read fails the task cards keep the served order with no pick line and no Work on this now", async () => {
  const client = stack({ now: fit("t2") });
  client.seed("myDay", { ok: false, message: null, status: 503 });
  await withApp(client, async container => {
    expect(lead(container)).toBeNull();
    expect(buttons(front(container), "Work on this now")).toEqual([]);
    expect(buttons(front(container), "Done")).toHaveLength(1);
    expect(await taskTitles(container)).toEqual(["Write the report", "Call the bank", "Plan the offsite"]);
  });
});
