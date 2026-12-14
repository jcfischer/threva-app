import type { MemoryClient } from "@desk/memory-client";
import type { DeskDay, DeskItem, DeskView, MailRule, MailSweep, MyDayOutline, MyDayRead, OutlineRow, StudioList, StudioNote, StudioThread } from "@desk/types";

export const NOW = Date.parse("2026-11-13T10:00:00+01:00");
export const DAY = "2026-11-13";

const SERVED_DEVELOPMENT_KINDS: readonly DeskItem["kind"][] = ["decision", "grilling", "agent-failed", "agent-blocked", "escalation"];

export function item(overrides: Partial<DeskItem> & Pick<DeskItem, "key" | "kind">): DeskItem {
  return {
    lane: SERVED_DEVELOPMENT_KINDS.includes(overrides.kind) ? "development" : "personal",
    source: "test",
    area: null,
    title: `Item ${overrides.key}`,
    why: "Because.",
    score: 1,
    urgency: "today",
    actions: [],
    detail: { summary: "", links: [] },
    ...overrides,
  };
}

export function afterMeeting(key: string, title: string): DeskItem {
  return item({
    key: `after-${key}`,
    kind: "meeting-after",
    title: `${title} ended.`,
    why: "It ended 5 minutes ago.",
    eventKey: key,
    detail: { summary: title, links: [] },
  });
}

export const STARTED = { phase: "started", undos: [], dayUndo: null, studioTasks: [], alternates: [], cap: 5, configuredCaps: { cap: 5, topN: 3 }, capsOverridden: false } as const satisfies Omit<DeskDay, "date" | "items">;

export function view(overrides: Partial<DeskView> = {}): DeskView {
  return { generatedAt: NOW, displayName: null, items: [], today: [], ...overrides };
}

export const OPEN_NOW = {
  at: NOW,
  gap: { kind: "open", through: NOW + 8 * 60 * 60 * 1000, asOf: NOW },
  next: { kind: "none", reason: { code: "day.no-task" } },
} as const satisfies MyDayRead["now"];

export function served(outline: MyDayOutline, extra: Partial<Pick<MyDayRead, "work" | "now" | "items">> = {}): MyDayRead {
  return { work: { confirmedIds: [], selection: { kind: "automatic" } }, now: OPEN_NOW, items: [], ...outline, ...extra };
}

export function seededApp(client: MemoryClient, {
  desk = view(),
  myDay = { date: DAY, revision: 1, outline: { id: "root", title: "Everything", ordering: "parallel", weight: 1, children: [] } },
  rules = [],
}: { desk?: DeskView | (() => DeskView); myDay?: MyDayOutline; rules?: MailRule[] } = {}): void {
  client.seed("desk", () => ({ ok: true, data: typeof desk === "function" ? desk() : desk }));
  client.seed("studio", { ok: true, data: { studio: null } });
  client.seed("rules", { ok: true, data: { rules } });
  client.seed("myDay", { ok: true, data: served(myDay) });
}

export const TANA_URL = "https://app.tana.inc/?nodeid=tanaNode1";
const SYNCED_AT = "2026-11-13T08:00:00Z";
const TANA_EXTERNAL = { source: "tana", url: TANA_URL, syncedAt: SYNCED_AT };

export function tanaDay(): MyDayOutline {
  const row = (id: string, title: string, extra: Partial<OutlineRow> = {}): OutlineRow => ({ id, title, weight: 50, ordering: "parallel", children: [], ...extra });
  return {
    date: DAY, revision: 3,
    outline: row("root", "Everything", { children: [
      row("area:work", "Work", { weight: 60, children: [
        row("ext-group:tana", "From Tana", { external: { source: "tana", syncedAt: SYNCED_AT }, children: [
          row("ext:tana:tanaNode1", "Call the printer", { note: "Ask about the **proof** for the flyer.", dueDate: "2026-11-15", external: TANA_EXTERNAL }),
          row("ext:tana:tanaNode2", "Sort the receipts", { dueDate: "2026-11-16", external: { source: "tana", syncedAt: SYNCED_AT } }),
        ] }),
        row("plain", "Book the room", { dueDate: "2026-11-15", note: "Room for twelve." }),
      ] }),
    ] }),
  };
}

export function tanaDesk(): DeskView {
  return view({ myDay: { ...STARTED, date: DAY, items: [
    { task: { id: "ext:tana:tanaNode1", title: "Call the printer", external: TANA_EXTERNAL }, areaTitle: "Work" },
    { task: { id: "plain", title: "Book the room" }, areaTitle: "Work" },
  ] } });
}

export function sweep(overrides: Partial<MailSweep> = {}): MailSweep {
  return { id: "news", kind: "sweep", basis: "sender", target: "archive", labelPhrase: { code: "mail.sweep-category", params: { category: "Newsletters" } }, title: "Weekly news", why: "Unread.", mails: [], ...overrides };
}

export function thread(slug: string, waitsOnYou: boolean, answered = false): StudioThread {
  const note: StudioNote = { at: "2026-11-13T08:00:00+01:00", kind: "note", status: "open", text: "A note waiting on you." };
  return {
    slug,
    type: "question",
    question: `Question ${slug}?`,
    stand: "Where it stands.",
    notes: [note],
    derived: { waitsOnYou, notes: { open: [note], kept: [] } },
    responses: answered ? [{ at: "2026-11-13T09:00:00+01:00", re: note.at, text: "My answer." }] : [],
  };
}

export function studio(...threads: StudioThread[]): StudioList {
  return { studio: { active: threads } };
}
