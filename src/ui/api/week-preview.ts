import type { CalendarDayCoverage, WeekGap, WeekHold, WeekPreview } from "@the-metafactory/cortex/desk-api";
import { validZone } from "./attention";
import { arrayOf, checkedResult, oneOf, time } from "./validation";
import { date, shape, text } from "./wall-strategy";

export type { WeekPreview };

type Day = WeekPreview["days"][number];
type Suggestion = WeekPreview["suggestions"][number];
const gap = oneOf({
  coverage: true, workday: true, window: true, commitment: true, duration: true, priority: true, plan: true,
} satisfies Record<WeekGap, true>);
const hold = oneOf({
  blocked: true, deferred: true, recurring: true, duration: true, unranked: true, capacity: true, unknown: true,
} satisfies Record<WeekHold, true>);
const missing = shape<CalendarDayCoverage["missingSources"][number]>({
  source: value => value === "" || text(value),
  reason: oneOf({
    "calendar.not-read": true, "calendar.read-failed": true, "calendar.stale": true, "calendar.capability-unknown": true,
    "calendar.output-incomplete": true, "calendar.coverage-missing": true, "calendar.reading-incomplete": true,
    "calendar.event-outside-coverage": true, "calendar.source-unavailable": true, "calendar.interval-uncovered": true,
    "calendar.no-coverage": true, "calendar.event-unverified": true,
  }),
});
export const validWeekRevision = (value: unknown): value is string => text(value) && /^[a-f0-9]{64}$/.test(value);
const preview = shape<WeekPreview>({
  revision: validWeekRevision, outlineRevision: time, startDate: date, endDate: date, timeZone: validZone,
  complete: value => typeof value === "boolean", gaps: arrayOf(gap),
  days: arrayOf(shape<Day>({
    date, coverage: oneOf({ complete: true, partial: true, unknown: true }),
    missingSources: arrayOf(missing), disabled: arrayOf(shape({ source: text, calendarId: text })),
    dayOff: value => value === null || typeof value === "boolean",
    remainingMinutes: value => value === null || time(value), gaps: arrayOf(gap),
  })),
  held: arrayOf(shape({ id: text, reason: hold })),
  suggestions: arrayOf(shape<Suggestion>({
    id: text, date, minutes: value => time(value) && value > 0,
    reasons: arrayOf(oneOf({ manual: true, due: true, balance: true, focus: true, fits: true })),
  })),
});

function consistent(data: WeekPreview) {
  const { days, suggestions, held } = data;
  if (days.length !== 7 || days[6].date !== data.endDate || data.complete !== (data.gaps.length === 0)) return false;
  const start = Date.parse(data.startDate);
  for (const [index, day] of days.entries()) {
    if (Date.parse(day.date) !== start + index * 86400000 || day.gaps.some(reason => !data.gaps.includes(reason))) return false;
    if (day.remainingMinutes === null && !day.gaps.length) return false;
    if ((day.gaps.length || day.dayOff !== false || day.coverage !== "complete" || day.missingSources.length) && day.remainingMinutes) return false;
  }
  const ids = [...suggestions, ...held].map(task => task.id);
  if (new Set(ids).size !== ids.length || new Set(suggestions.map(task => task.date)).size !== suggestions.length) return false;
  return suggestions.every(task => {
    const day = days.find(row => row.date === task.date);
    return day?.remainingMinutes != null && day.remainingMinutes >= task.minutes && task.reasons.length > 0;
  });
}

export function weekPreviewResult(reply: unknown, revision: string, signal?: AbortSignal) {
  return checkedResult(reply, (data): data is WeekPreview => preview(data) && data.revision === revision && consistent(data), signal);
}
