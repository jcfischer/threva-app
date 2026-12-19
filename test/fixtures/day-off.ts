import type { DeskView } from "@desk/types";
import { item, STARTED, view } from "./desk";

export const date = "2026-12-13";

export function sunday(phase: "started" | "proposed" = "started"): DeskView {
  const prompts = Array.from({ length: 20 }, (_, i) => item({ kind: "reminder", attention: "action", title: `Question ${i}`, key: `prompt-${i}`, score: 80 }));
  const pin = { kind: "task", id: "pin", title: "Book tickets", inPlan: true, reason: "pinned" } as const;
  const personal = { kind: "task", id: "personal", title: "Visit family", inPlan: true, reason: "personal" } as const;
  return view({
    generatedAt: Date.parse(date + "T12:00:00Z"), timeZone: "Europe/Zurich", items: prompts,
    sources: [{ id: "sample", ok: false }],
    myDay: { ...STARTED, phase, date, items: [personal, pin].map(({ id, title }) => ({ task: { id, title }, areaTitle: "Home" })) },
    dayOff: {
      date,
      primary: [pin, { kind: "task", id: "deadline", title: "Submit renewal", inPlan: false, reason: "deadline" }, personal],
      setAside: [
        { kind: "task", id: "routine", title: "Sort receipts", inPlan: false, reason: "routine" },
        ...prompts.map(({ key }) => ({ kind: "item", key, reason: "stale" } as const)),
      ],
    },
  });
}

export function sundayWithRoutineInPlan(phase: "started" | "proposed"): DeskView {
  const desk = sunday(phase);
  const routine = desk.dayOff?.setAside.find(row => row.reason === "routine");
  if (!desk.myDay || routine?.kind !== "task") throw new Error("Missing routine task");
  routine.inPlan = true;
  desk.myDay.items = [...desk.myDay.items, { task: { id: routine.id, title: routine.title }, areaTitle: "Work" }];
  return desk;
}
