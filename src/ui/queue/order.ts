import type { DayGap, DayPick, DeskDay, DeskEvent, DeskItem, DeskItemKind, DeskView, MailRound, MailRoundMail, MailSweep, PickCode, StudioList, StudioThread, TodayTask } from "@desk/types";
import { isRuleOffer } from "../arrivals/outcomes";
import { waitsOnYou } from "../studio/served";

export type Entry =
  | { k: string; type: "agent"; item: DeskItem }
  | { k: string; type: "handoff"; item: DeskItem }
  | { k: string; type: "thread"; thread: StudioThread; waits: boolean }
  | { k: string; type: "item"; item: DeskItem; fresh: boolean }
  | { k: string; type: "task"; task: TodayTask; studio: string | null; lead: TaskLead | null; revision: number | null }
  | { k: string; type: "proposal"; day: DeskDay }
  | { k: string; type: "close" }
  | { k: string; type: "mail"; item: DeskItem; learning: boolean }
  | { k: string; type: "rule"; item: DeskItem }
  | { k: string; type: "sweep"; sweep: MailSweep }
  | { k: string; type: "round"; round: OpenRound; step: RoundStep; learning: boolean; timeZone?: string }
  | { k: string; type: "soon"; item: DeskItem; event: DeskEvent | null }
  | { k: string; type: "after"; item: DeskItem };

export type OpenRound = MailRound & { id: string };

export type RoundStep =
  | { kind: "group"; sweep: MailSweep }
  | { kind: "mail"; mail: MailRoundMail; item: DeskItem | null };

export function isOpenRound(round: MailRound | undefined): round is OpenRound {
  return round !== undefined && round.due && round.id !== null && round.mails.length > 0;
}

export function nextRound(view: DeskView): MailRound | null {
  return view.mailRound && !isOpenRound(view.mailRound) ? view.mailRound : null;
}

const servedSweeps = (view: Pick<DeskView, "mailSweeps" | "mailDigests">): MailSweep[] => [...(view.mailSweeps ?? []), ...(view.mailDigests ?? [])];

export function roundStep(round: OpenRound, view: Pick<DeskView, "items" | "mailSweeps" | "mailDigests">): RoundStep {
  const members = new Map(round.mails.map((mail) => [mail.key, mail]));
  const served = servedSweeps(view);
  for (const group of round.groups) {
    const left = group.mails.flatMap((key) => members.get(key) ?? []);
    const sweep = served.find((s) => s.id === group.id);
    if (left.length > 0 && sweep) return { kind: "group", sweep: { ...sweep, mails: left.map(({ key, from, subject, url }) => ({ key, from, subject, url })) } };
  }
  const [mail] = round.mails as [MailRoundMail, ...MailRoundMail[]];
  return { kind: "mail", mail, item: view.items.find((item) => item.key === mail.key) ?? null };
}

export type TaskLead =
  | { kind: "suggested"; reason: PickCode; gap: DayGap }
  | { kind: "chosen"; gap: DayGap }
  | { kind: "unavailable"; reason: string };

export interface DayTask {
  task: TodayTask;
  lead: TaskLead | null;
}

export function dayTaskOrder(tasks: readonly TodayTask[], pick: DayPick | null): DayTask[] {
  const served = tasks.map((task): DayTask => ({ task, lead: null }));
  if (!pick) return served;
  const { selection } = pick.work;
  const { gap, next } = pick.now;
  if (selection.kind === "unavailable") {
    return served.map((entry, index) => (index === 0 ? { ...entry, lead: { kind: "unavailable", reason: selection.reason } } : entry));
  }
  const front = selection.kind === "manual"
    ? { id: selection.id, lead: { kind: "chosen", gap } as const }
    : next.kind === "none" ? null : { id: next.item.task.id, lead: { kind: "suggested", reason: next.reason.code, gap } as const };
  const chosen = front ? served.find((entry) => entry.task.task.id === front.id) : undefined;
  if (!front || !chosen) return served;
  return [{ ...chosen, lead: front.lead }, ...served.filter((entry) => entry !== chosen)];
}

export interface Session {
  readonly skip: readonly string[];
  readonly pin: string | null;
}

export const EMPTY_SESSION: Session = { skip: [], pin: null };

export function isInterrupting(item: DeskItem): boolean {
  return item.interrupt?.reason !== undefined && item.interrupt.delivery !== "held";
}

const AGENT_KINDS: ReadonlySet<DeskItemKind> = new Set(["agent-blocked", "decision", "grilling", "escalation", "agent-failed"]);

const DAY = 24 * 60 * 60 * 1000;

export function isMailItem(item: DeskItem): boolean {
  return item.kind === "mail";
}

export function isMeetingItem(item: DeskItem): boolean {
  return item.kind === "meeting";
}

export function isAfterMeetingItem(item: DeskItem): boolean {
  return item.kind === "meeting-after";
}

export function isMailHandoff(item: DeskItem): boolean {
  return item.kind === "mail-handoff";
}

export function isAgentItem(item: DeskItem): boolean {
  return AGENT_KINDS.has(item.kind);
}

export function buildQueue(
  view: DeskView,
  studio: StudioList | null,
  session: Session,
  now: number,
  pick: DayPick | null = null,
): Entry[] {
  const items = [...view.items].sort((a, b) => b.score - a.score);
  const isFresh = (item: DeskItem) => item.since !== undefined && now - item.since < DAY;
  const eventFor = (item: DeskItem) => view.today.find((e) => e.key === item.eventKey) ?? null;
  const other = (i: DeskItem) => !isAgentItem(i) && !isMailHandoff(i) && !isMailItem(i) && !isMeetingItem(i) && !isAfterMeetingItem(i) && !isRuleOffer(i);
  const learning = view.mailLearning === true;
  const round = view.mailRound;
  const outsideRound = (item: DeskItem) => !round || isInterrupting(item);
  const roundEntries: Entry[] = isOpenRound(round)
    ? [{ k: `r:${round.id}`, type: "round", round, step: roundStep(round, view), learning, ...(view.timeZone ? { timeZone: view.timeZone } : {}) }]
    : [];
  const sweeps = round ? [] : servedSweeps(view);

  const queue: Entry[] = [
    ...items.filter(isMeetingItem).map((item): Entry => ({ k: `i:${item.key}`, type: "soon", item, event: eventFor(item) })),
    ...items.filter(isAfterMeetingItem).map((item): Entry => ({ k: `i:${item.key}`, type: "after", item })),
    ...items.filter(isAgentItem).map((item): Entry => ({ k: `i:${item.key}`, type: "agent", item })),
    ...items.filter(isMailHandoff).map((item): Entry => ({ k: `i:${item.key}`, type: "handoff", item })),
    ...roundEntries,
    ...sweeps.map((sweep): Entry => ({ k: `s:${sweep.id}`, type: "sweep", sweep })),
    ...items.filter((i) => isMailItem(i) && outsideRound(i)).map((item): Entry => ({ k: `i:${item.key}`, type: "mail", item, learning })),
    ...items.filter(isRuleOffer).map((item): Entry => ({ k: `i:${item.key}`, type: "rule", item })),
    ...(studio?.studio?.active ?? []).filter(waitsOnYou).map((thread): Entry => ({ k: `t:${thread.slug}`, type: "thread", thread, waits: true })),
    ...items.filter((i) => other(i) && isFresh(i)).map((item): Entry => ({ k: `i:${item.key}`, type: "item", item, fresh: true })),
    ...items.filter((i) => other(i) && !isFresh(i)).map((item): Entry => ({ k: `i:${item.key}`, type: "item", item, fresh: false })),
    ...dayEntries(view.myDay, pick),
  ];

  return promoteInterruptions(applySession(queue, session), view.items, session.pin);
}

export const PROPOSAL_KEY = "day:proposal";
export const CLOSE_KEY = "day:close";

function dayEntries(day: DeskDay | undefined, pick: DayPick | null): Entry[] {
  if (!day) return [];
  switch (day.phase) {
    case "proposed":
      return day.items.length > 0 ? [{ k: PROPOSAL_KEY, type: "proposal", day }] : [];
    case "started": {
      const current = pick?.date === day.date ? pick : null;
      return [
        ...dayTaskOrder(day.items, current).map(({ task, lead }): Entry => ({ k: `d:${task.task.id}`, type: "task", task, lead, revision: current?.revision ?? null, studio: day.studioTasks.find((s) => s.id === task.task.id)?.slug ?? null })),
        { k: CLOSE_KEY, type: "close" },
      ];
    }
    default:
      return [];
  }
}

function promoteInterruptions(ordered: readonly Entry[], items: readonly DeskItem[], pin: string | null): Entry[] {
  const byKey = new Map(ordered.map(entry => [entry.k, entry]));
  const urgent = items.filter(isInterrupting).flatMap(item => {
    const entry = byKey.get(`i:${item.key}`);
    return entry ? [entry] : [];
  });
  const selected = urgent.findIndex(entry => entry.k === pin);
  if (selected > 0) urgent.unshift(...urgent.splice(selected, 1));
  const urgentKeys = new Set(urgent.map(entry => entry.k));
  return [...urgent, ...ordered.filter(entry => !urgentKeys.has(entry.k))];
}

export function applySession(queue: readonly Entry[], session: Session): Entry[] {
  const skipped = session.skip.flatMap((k) => queue.filter((e) => e.k === k));
  const ordered = [...queue.filter((e) => !session.skip.includes(e.k)), ...skipped];
  const pin = ordered.findIndex((e) => e.k === session.pin);
  if (pin > 0) ordered.unshift(...ordered.splice(pin, 1));
  return ordered;
}

export function skip(session: Session, k: string): Session {
  return { skip: [...session.skip.filter((s) => s !== k), k], pin: session.pin === k ? null : session.pin };
}

export function pin(session: Session, k: string): Session {
  return { ...session, skip: session.skip.filter((s) => s !== k), pin: session.pin === k ? null : k };
}
