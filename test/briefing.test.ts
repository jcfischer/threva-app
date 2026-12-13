import { describe, expect, test } from "bun:test";
import type { DeskView } from "@desk/types";
import { briefing } from "../src/ui/day/briefing";
import { buildQueue, EMPTY_SESSION, pin } from "../src/ui/queue/order";
import { item, NOW, view } from "./fixtures/desk";

const coverage = { id: "schedule", kind: "calendar" as const, calendars: ["events"], readAt: NOW, from: NOW - 1, to: NOW + 3600000, provenance: "fixture" };
const meeting = { key: "event", title: "Check-in", at: NOW + 60000, kind: "meeting" } as const;
const soon = item({ key: "soon", kind: "meeting", eventKey: meeting.key });
const decision = item({ key: "review", kind: "decision", title: "Choose a route", why: "Two alternatives" });

function read(desk: DeskView, now = NOW) {
  return briefing(desk, buildQueue(desk, null, EMPTY_SESSION, now), now);
}

describe("Day briefing", () => {
  test("retains the first supported Desk action, next listed meeting and verbatim deferral", () => {
    const desk = view({
      items: [decision, item({ key: "other", kind: "grilling", score: 50 }), soon],
      today: [{ ...meeting, key: "later", at: NOW + 120000 }, { ...meeting, key: "before", at: NOW - 1 }, meeting],
      agents: { line: "", waiting: 3, working: [{ title: "Prepare", note: "", since: NOW }] },
      deferred: [{ key: "mail", title: "Draft", until: "after a reply" }],
      calendarAvailability: { sources: [coverage], events: [] },
    });
    const result = read(desk);
    expect(result).toEqual({
      judgment: { key: "i:review", title: decision.title, why: decision.why },
      meeting: { key: "i:soon", title: meeting.title, at: meeting.at },
      working: 1,
      deferred: { title: "Draft", until: "after a reply" },
      failed: [],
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
    expect(result.failed).toEqual(["offline"]);
    expect(result.meeting).toEqual({ title: valid.title, at: valid.at, key: "i:soon" });
  });

  test("omits unsupported, held and outdated judgments", () => {
    const items = [
      ...(["stale", "conflicted", "unavailable"] as const).map(freshness => ({ ...decision, key: freshness, freshness })),
      item({ key: "held", kind: "decision", interrupt: { delivery: "held", reason: { code: "mail.vip" } } }),
      item({ key: "update", kind: "decision", attention: "update" }),
      item({ key: "later", kind: "decision", urgency: "this-week" }),
      item({ key: "waiting", kind: "decision", urgency: "waiting" }),
      item({ key: "info", kind: "sensor" }),
      item({ key: "checking", kind: "decision", checking: true }),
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
    expect(read(view({ calendarAvailability: { sources: [{ id: "inbox", kind: "attention" }], events: [] } })).calendarUnknown).toBe(true);
    expect(read(view({ calendarAvailability: { sources: [coverage], events: [] } }), coverage.to).calendarUnknown).toBe(true);
  });
});
