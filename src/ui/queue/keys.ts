import type { DeskDay, MailSweep, MyDayCommand, TodayTask } from "@desk/types";
import type { TextKey } from "../i18n/catalog";
import type { Entry } from "./order";

export type EnterAct = { label: TextKey } & ({ mail: Record<string, unknown> } | { myDay: MyDayCommand });

export interface KeyMap {
  enter: EnterAct | null;
  esc: { kind: "skip" | "dismiss"; label: TextKey };
}

export function taskDone(task: TodayTask): EnterAct {
  return { label: "card.task.done", myDay: { op: "done", id: task.task.id } };
}

export function startDay(day: Pick<DeskDay, "items">): EnterAct {
  return { label: "card.day.start", myDay: { op: "start", ids: day.items.map((item) => item.task.id) } };
}

function frontEnter(front: Entry): EnterAct | null {
  switch (front.type) {
    case "task":
      return front.studio === null ? taskDone(front.task) : null;
    case "proposal":
      return startDay(front.day);
    case "sweep":
      return sweepEnter(front.sweep);
    case "round":
      return front.step.kind === "group" ? sweepEnter(front.step.sweep) : null;
    default:
      return null;
  }
}

export function sweepEnter(sweep: MailSweep): EnterAct {
  return { label: sweep.target === "archive" ? "card.sweep.archive" : "card.sweep.letGo", mail: { action: "sweep", sweep: sweep.id, keys: sweep.mails.map((m) => m.key), target: sweep.target } };
}

export function keyMap(front: Entry | undefined): KeyMap | null {
  if (!front) return null;
  return {
    enter: frontEnter(front),
    esc: front.type === "after" ? { kind: "dismiss", label: "meeting.after.nothing" } : { kind: "skip", label: "queue.skip" },
  };
}

export function allowsCardKey(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  if ((target instanceof HTMLElement && target.isContentEditable) || target.closest("input, textarea, select, [role=textbox]")) return false;
  return event.key !== "Enter" || !target.closest("button, summary, a[href], [role=button]");
}
