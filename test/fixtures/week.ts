import { row } from "./outline";
import { served, view } from "./desk";

export const midnight = "2026-11-15";
export const busy = "2026-11-20";
export const weekDesk = view({ timeZone: "Europe/Zurich", generatedAt: Date.parse("2026-11-14T23:05:00Z") });
export const weekTasks = Array.from({ length: 6 }, (_, index) => row(`Review ${index + 1}`, { dueDate: busy }));
export function weekDay(updated: boolean) {
  const rows = updated ? weekTasks : weekTasks.slice(0, 1);
  return served({ date: midnight, revision: updated ? 2 : 1, outline: row("root", { children: [
    row("area:work", { children: [
      row("project", { children: rows }),
      row("Arrival", { startDate: midnight }),
      row("Finished", { dueDate: busy, done: true }),
      row("Unscheduled"),
    ] }),
  ] }) });
}
