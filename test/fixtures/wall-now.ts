import type { MyDayRead, OutlineRow } from "@desk/types";
import { localDate } from "../../src/ui/day/earlier";
import { served } from "./desk";

const row = (id: string, title: string, children: OutlineRow[] = []): OutlineRow => ({
  id, title, children, ordering: "parallel", weight: 1,
});

const area = "Workshop";
export const FIRST_CHOICE = "Send the invitation";
export const LONG_CHOICE = "Review the workshop plan before sending it to the remaining organizers and confirming the proposed dates and meeting room";
export const CHOICE_CONTEXT = "Workshop · Spring session";
const tasks = [
  { task: row("invite", FIRST_CHOICE), path: [] },
  { task: row("review", LONG_CHOICE), path: ["Spring session"] },
].map(({ task, path }): MyDayRead["items"][number] => ({
  task, path, areaId: "workshop", areaTitle: area, score: 1, urgency: 0, reason: "balance", trace: "",
}));

export function wallDay(at: number, selection: MyDayRead["work"]["selection"], revision = 1): MyDayRead {
  const [first, second] = tasks;
  return served({
    date: localDate(at), revision,
    outline: row("root", "Everything", [row("workshop", area, [first.task, row("spring-session", "Spring session", [second.task])])]),
  }, {
    items: tasks,
    work: { selection, confirmedIds: tasks.map(item => item.task.id) },
    now: {
      at,
      gap: { kind: "open", through: at + 60 * 60_000, asOf: at },
      next: { kind: "normal", item: first, reason: { code: "day.first-task" } },
    },
  });
}
