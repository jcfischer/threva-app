import type { EveningReview, EveningRequest, EveningReceipt } from "@the-metafactory/cortex/desk-api";
import { arrayOf, checkedResult, oneOf, time } from "./validation";
import { date, shape, text } from "./wall-strategy";

export type { EveningReview, EveningRequest, EveningReceipt };

const count = (value: unknown) => value === null || time(value);
const rows = arrayOf(shape<NonNullable<EveningReview["intentions"]>[number]>({
  taskId: text, title: value => value === null || text(value),
  status: oneOf({ handled: true, skipped: true, missed: true, outstanding: true, unknown: true }),
  carried: value => typeof value === "boolean",
}));
const review = shape<EveningReview>({
  day: date, version: value => text(value) && /^[a-f0-9]{64}$/.test(value),
  intentions: value => value === null || rows(value),
  carryOver: arrayOf(shape({ taskId: text, title: text })),
  weekly: shape<EveningReview["weekly"]>({
    from: date, through: date, daysObserved: value => time(value) && value <= 7,
    helped: count, missed: count, unknown: count, upkeepMinutes: count,
  }),
});
const receipt = shape<EveningReceipt>({ day: date, forDay: date, taskId: text, requestId: text });

function uniqueTasks(items: readonly { taskId: string }[]) {
  return new Set(items.map(row => row.taskId)).size === items.length;
}

export function eveningResult(result: unknown) {
  return checkedResult(result, (value): value is EveningReview =>
    review(value) && value.weekly.through === value.day && value.weekly.from <= value.day &&
    uniqueTasks(value.carryOver) && uniqueTasks(value.intentions ?? []));
}

export function carryResult(result: unknown, input: EveningRequest, requestId: string) {
  return checkedResult(result, (value): value is EveningReceipt =>
    receipt(value) && value.taskId === input.taskId && value.requestId === requestId &&
    Date.parse(value.forDay) - Date.parse(value.day) === 86400000);
}
