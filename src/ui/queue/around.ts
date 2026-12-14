import type { InterruptReason, MailSweep } from "@desk/types";
import type { TextKey } from "../i18n";
import { agentShowsWhy } from "../cards/agent-body";
import type { Entry } from "./order";

export const THEN_TITLES = 3;

const REASON_MESSAGES = new Map<string, TextKey>([
  ["meeting.soon", "interrupt.reason.meetingSoon"],
  ["reminder.due", "interrupt.reason.reminderDue"],
  ["mail.meeting-today", "interrupt.reason.meetingToday"],
  ["mail.deadline-today", "interrupt.reason.deadlineToday"],
  ["mail.vip", "interrupt.reason.vip"],
  ["mail.ranked", "interrupt.reason.ranked"],
]);

export function interruptionReasonMessage(code: string): TextKey | undefined {
  return REASON_MESSAGES.get(code);
}

export type WhyNow =
  | { kind: "cortex"; text: string }
  | { kind: "interrupt"; reason: InterruptReason; text: string }
  | { kind: "thread" }
  | { kind: "task" };

export interface SweepLink {
  k: string;
  group: Pick<MailSweep, "kind" | "basis" | "labelPhrase">;
  count: number;
  archive: boolean;
}

export interface ThenLine {
  titles: { k: string; title: string }[];
  more: number;
  sweeps: SweepLink[];
  round: { k: string; count: number } | null;
}

export interface Around {
  why: WhyNow | null;
  then: ThenLine | null;
}

export function whyNow(entry: Entry): WhyNow | null {
  switch (entry.type) {
    case "agent":
    case "handoff":
    case "item":
    case "mail":
    case "rule":
    case "soon":
    case "after":
      if (entry.type === "agent" && !agentShowsWhy(entry.item)) return null;
      if (entry.item.interrupt?.reason) {
        const reason = entry.item.interrupt.reason;
        if (!interruptionReasonMessage(reason.code) && !entry.item.why) return null;
        return { kind: "interrupt", reason, text: entry.item.why };
      }
      return entry.item.why ? { kind: "cortex", text: entry.item.why } : null;
    case "sweep":
      return entry.sweep.why ? { kind: "cortex", text: entry.sweep.why } : null;
    case "round":
      return null;
    case "thread":
      return entry.waits ? { kind: "thread" } : null;
    case "task":
    case "proposal":
      return { kind: "task" };
    case "close":
      return null;
  }
}

export function entryTitle(entry: Entry): string {
  switch (entry.type) {
    case "agent":
    case "handoff":
    case "item":
    case "mail":
    case "rule":
    case "soon":
    case "after":
      return entry.item.title;
    case "sweep":
      return entry.sweep.title;
    case "round":
      return "";
    case "thread":
      return entry.thread.question;
    case "task":
      return entry.task.task.title;
    case "proposal":
      return entry.day.items.map((item) => item.task.title).join(" · ");
    case "close":
      return "";
  }
}

export function around(queue: readonly Entry[]): Around {
  const [first, ...rest] = queue;
  if (!first) return { why: null, then: null };
  if (rest.length === 0) return { why: whyNow(first), then: null };
  const cards = rest.filter((e) => e.type !== "sweep" && e.type !== "round" && e.type !== "close");
  const round = rest.find((e) => e.type === "round");
  const sweeps = rest.flatMap((e): SweepLink[] => (e.type === "sweep" ? [{ k: e.k, group: e.sweep, count: e.sweep.mails.length, archive: e.sweep.target === "archive" }] : []));
  return {
    why: whyNow(first),
    then: { titles: cards.slice(0, THEN_TITLES).map((e) => ({ k: e.k, title: entryTitle(e) })), more: Math.max(0, cards.length - THEN_TITLES), sweeps, round: round ? { k: round.k, count: round.round.mails.length } : null },
  };
}

export function meetingCard(queue: readonly Entry[], eventKey: string): Entry | undefined {
  return queue.find((e) => (e.type === "soon" || e.type === "after") && e.item.eventKey === eventKey);
}

export function taskCard(queue: readonly Entry[], id: string): Entry | undefined {
  return queue.find((e) => e.type === "task" && e.task.task.id === id) ?? queue.find((e) => e.type === "proposal" && e.day.items.some((item) => item.task.id === id));
}

export function inboxCard(queue: readonly Entry[]): Entry | undefined {
  return queue.find((e) => e.type === "round") ?? queue.find((e) => e.type === "sweep") ?? queue.find((e) => e.type === "mail");
}
