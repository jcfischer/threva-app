import { describe, expect, test } from "bun:test";
import type { DeskView } from "@desk/types";
import { briefing } from "../src/ui/day/briefing";
import { buildQueue, EMPTY_SESSION, pin } from "../src/ui/queue/order";
import { dayOrder } from "../src/ui/queue/day-off";
import { sunday } from "./fixtures/day-off";
import { item, NOW, view } from "./fixtures/desk";

const coverage = { id: "schedule", kind: "calendar" as const, calendars: ["events"], readAt: NOW, from: NOW - 1, to: NOW + 3600000, provenance: "fixture" };
const meeting = { key: "event", title: "Check-in", at: NOW + 60000, kind: "meeting" } as const;
const soon = item({ key: "soon", kind: "meeting", eventKey: meeting.key });
const decision = item({ key: "review", kind: "reminder", attention: "action", title: "Choose a route", why: "Two alternatives" });

function read(desk: DeskView, now = NOW) {
  return briefing(desk, buildQueue(desk, null, EMPTY_SESSION, now), now);
}

describe("Day briefing", () => {
  test("retains the first ranked Desk action, next listed meeting and verbatim deferral", () => {
    const desk = view({
      items: [decision, item({ key: "other", kind: "reminder", attention: "action", score: 50 }), soon],
      today: [{ ...meeting, key: "later", at: NOW + 120000 }, { ...meeting, key: "before", at: NOW - 1 }, meeting],
      agents: { line: "", waiting: 3, working: [{ title: "Prepare", note: "", since: NOW }] },
      deferred: [{ key: "mail", title: "Draft", until: "after a reply" }],
      calendarAvailability: { sources: [coverage], events: [] },
    });
    const result = read(desk);
    expect(result).toEqual({
      judgment: { key: "i:other", title: "Item other", why: "Because." },
      meeting: { key: "i:soon", title: meeting.title, at: meeting.at },
      allDay: [],
      working: 1,
      deferred: { title: "Draft", until: "after a reply" },
      failed: [],
      unknown: [],
      stale: [],
      missing: [],
      calendarUnknown: false,
    });
    for (const key of [result.judgment?.key, result.meeting?.key]) {
      if (!key) throw new Error("Missing card key");
      expect(buildQueue(desk, null, pin(EMPTY_SESSION, key), NOW).at(0)?.k).toBe(key);
    }
    expect(read(desk, meeting.at + 1).meeting).toEqual({ title: meeting.title, at: NOW + 120000 });
    expect(read(view()).judgment).toBeUndefined();
  });

  test("skips stale and failed meetings before selecting the next supported commitment", () => {
    const valid = { ...meeting, source: coverage.id, at: NOW + 180000 };
    const result = read(view({
      sources: [{ id: "offline", ok: false }],
      calendarAvailability: { sources: [coverage, { id: "old", kind: "unknown", reasonPhrase: { code: "calendar.stale", params: { source: "old" } } }], events: [] },
      today: [{ ...meeting, source: "old", key: "old" }, { ...meeting, source: "offline", key: "offline", at: NOW + 120000 }, valid],
      items: [soon],
    }));
    expect(result.stale).toEqual(["old"]);
    expect(result.missing).toEqual(["offline"]);
    expect(result.meeting).toEqual({ title: valid.title, at: valid.at, key: "i:soon" });
  });

  test("checks the event time separately from the current coverage warning and keeps the first tie", () => {
    const calendarAvailability = { sources: [{ ...coverage, from: meeting.at }], events: [] };
    const event = { ...meeting, source: coverage.id };
    const result = read(view({
      calendarAvailability,
      items: [{ ...soon, source: coverage.id }],
      today: [
        { ...event, key: "early", at: meeting.at - 1 },
        { ...event, key: "later", at: meeting.at + 1 },
        event,
        { ...event, key: "tie", title: "Other check-in" },
      ],
    }));
    expect(result.missing).toEqual([coverage.id]);
    expect(result.meeting).toEqual({ title: meeting.title, at: meeting.at, key: "i:soon" });
    const outside = read(view({ calendarAvailability, today: [{ ...event, at: coverage.to }] }), meeting.at);
    expect(outside.calendarUnknown).toBe(false);
    expect(outside.meeting).toBeUndefined();
  });

  test("checks the matching item when the meeting lacks its own source, even without a queued card", () => {
    const later = { ...meeting, key: "later", source: coverage.id, at: meeting.at + 1 };
    const desk = view({
      sources: [{ id: "offline", ok: false }],
      calendarAvailability: {
        sources: [
          coverage,
          { id: "old", kind: "unknown", reasonPhrase: { code: "calendar.stale", params: { source: "old" } } },
          { id: "missing", kind: "unknown", reasonPhrase: { code: "calendar.no-coverage" } },
          { ...coverage, id: "expired", to: meeting.at },
        ],
        events: [],
      },
      today: [meeting, later],
    });
    for (const source of ["offline", "old", "missing", "expired"]) {
      const snapshot = { ...desk, items: [{ ...soon, source }] };
      expect(read(snapshot).meeting?.at).toBe(later.at);
      expect(briefing(snapshot, [], NOW).meeting?.at).toBe(later.at);
    }
    expect(read({ ...desk, items: [{ ...soon, freshness: "stale" }] }).meeting?.at).toBe(later.at);
    expect(read(view({ today: [meeting] })).meeting?.at).toBe(meeting.at);
  });

  test("omits unsupported, held and outdated judgments", () => {
    const items = [
      ...(["stale", "conflicted", "unavailable"] as const).map(freshness => ({ ...decision, key: freshness, freshness })),
      item({ key: "held", kind: "reminder", attention: "action", interrupt: { delivery: "held", reason: { code: "mail.vip" } } }),
      item({ key: "update", kind: "reminder", attention: "update" }),
      item({ key: "later", kind: "reminder", attention: "action", urgency: "this-week" }),
      item({ key: "waiting", kind: "reminder", attention: "action", urgency: "waiting" }),
      item({ key: "info", kind: "sensor" }),
      item({ key: "checking", kind: "reminder", attention: "action", checking: true }),
    ];
    expect(read(view({ items })).judgment).toBeUndefined();
    expect(briefing(view({ items: [decision] }), [], NOW).judgment).toBeUndefined();
    const task = item({ key: "explicit", kind: "reminder", attention: "action" });
    expect(read(view({ items: [...items, task] })).judgment?.key).toBe("i:explicit");
  });

  test("omits judgments from a failed source until it recovers", () => {
    const sources = [{ id: decision.source, ok: false }];
    const other = { ...decision, key: "alternative", source: "other" };
    expect(read(view({ sources, items: [decision] })).judgment).toBeUndefined();
    expect(read(view({ sources, items: [decision, other] })).judgment?.key).toBe("i:alternative");
    expect(read(view({ sources: [{ id: decision.source, ok: true }], items: [decision] })).judgment?.key).toBe("i:review");
  });

  test("does not promise pins that an active interruption would displace", () => {
    const urgent = item({ key: "urgent", kind: "mail", interrupt: { delivery: "pending", reason: { code: "mail.vip" } } });
    const desk = view({ today: [meeting], items: [decision, soon, urgent] });
    expect(read(desk).judgment).toBeUndefined();
    expect(read(desk).meeting?.key).toBeUndefined();
    expect(read(view({ ...desk, items: [decision, { ...soon, interrupt: urgent.interrupt }] })).meeting?.key).toBe("i:soon");
  });

  test("surfaces partial coverage without exposing raw diagnostics", () => {
    const result = read(view({
      sources: [{ id: "mail", ok: false, error: "private diagnostic" }, { id: "schedule", ok: true }],
      calendarAvailability: { sources: [coverage, { id: "other", kind: "unknown", reasonPhrase: { code: "calendar.no-coverage" } }], events: [] },
    }));
    expect(result.calendarUnknown).toBe(true);
    expect(result.failed).toEqual(["mail"]);
    expect(JSON.stringify(result)).not.toContain("private diagnostic");
    expect(read(view()).calendarUnknown).toBe(true);
    expect(read(view({ calendarAvailability: { sources: [{ id: "inbox", kind: "attention" }], events: [] } })).calendarUnknown).toBe(false);
    expect(read(view({ calendarAvailability: { sources: [coverage], events: [] } }), coverage.to).calendarUnknown).toBe(true);
  });
});

for (const phase of ["proposed", "started"] as const) {
  test(`the ${phase} day-off lead survives Show all and yields to a pin or interruption`, () => {
    const desk = sunday(phase);
    const draft = item({ kind: "mail-handoff", key: "draft", attention: "action", handoff: { id: "draft", state: "ready", line: "Ready", since: NOW } });
    desk.items.unshift(draft);
    desk.dayOff!.primary = [
      { kind: "item", key: draft.key, reason: "unclassified" },
      ...desk.dayOff!.primary.filter(row => row.reason === "personal"),
    ];
    const lead = (key: string | null) => {
      const order = dayOrder(desk, key)!;
      const queue = buildQueue(desk, null, { pin: key, skip: [] }, NOW, null, { order, showAll: true });
      return briefing(desk, queue, NOW, order).judgment;
    };
    expect(lead(null)).toMatchObject({ title: "Visit family", key: phase === "proposed" ? "day:proposal" : "d:personal" });
    expect(lead("i:prompt-2")?.key).toBe("i:prompt-2");
    desk.items.push({ ...decision, interrupt: { delivery: "pending", reason: { code: "mail.vip" } } });
    expect(lead("i:prompt-2")?.key).toBe("i:review");
    expect(read(view({ items: [draft] })).judgment).toBeUndefined();
  });
}

test("a waiting handoff stays inspectable after planned work and a pin never makes it a verified action", () => {
  const desk = sunday();
  delete desk.dayOff;
  desk.items = [item({ kind: "mail-handoff", key: "draft", urgency: "waiting", attention: "update",
    handoff: { id: "draft", state: "ready", line: "Review", findings: ["Conversation history incomplete."], since: NOW } })];
  const queue = buildQueue(desk, null, EMPTY_SESSION, NOW);
  expect(queue.map(entry => entry.k)).toEqual(["d:personal", "d:pin", "i:draft", "day:close"]);
  const selected = buildQueue(desk, null, pin(EMPTY_SESSION, "i:draft"), NOW);
  expect(selected[0]?.k).toBe("i:draft");
  expect(briefing(desk, selected, NOW).judgment?.title).toBe("Visit family");
});
