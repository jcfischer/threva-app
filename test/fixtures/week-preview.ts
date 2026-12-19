import type { WeekPreview } from "@the-metafactory/cortex/desk-api";
import { served, view } from "./desk";
import { row } from "./outline";

export function previewFixture() {
  const timeZone = "Europe/Zurich";
  const startDate = "2027-03-08";
  const revision = "a".repeat(64);
  const outline = served({ date: startDate, revision: 12, outline: row("root", { children: [
    row("Work", { children: [
      row("report", { title: "Submit report", dueDate: startDate }),
      row("draft", { title: "Draft outline", estimateMinutes: 30 }),
      row("wait", { title: "Waiting for approval" }),
      row("unknown", { title: "Check duration" }),
    ] }),
    row("Home", { children: [row("permit", { title: "Renew permit", dueDate: "2027-03-13" })] }),
  ] }) });
  const days = [0, 15, null, 45, 40, 0, 0].map((remainingMinutes, index): WeekPreview["days"][number] => ({
    date: "2027-03-" + String(index + 8).padStart(2, "0"),
    dayOff: index >= 5,
    coverage: index === 2 ? "partial" : "complete",
    missingSources: index === 2 ? [{ source: "Calendar B", reason: "calendar.interval-uncovered" }] : [],
    disabled: [], remainingMinutes, gaps: index === 2 ? ["coverage"] : [],
  }));
  const preview: WeekPreview = {
    revision, outlineRevision: outline.revision, startDate, endDate: days[6].date, timeZone, days,
    complete: false, gaps: ["coverage", "duration"],
    suggestions: [{ id: "draft", date: days[3].date, minutes: 30, reasons: ["balance", "fits"] }],
    held: [{ id: "wait", reason: "blocked" }, { id: "unknown", reason: "duration" }],
  };
  const desk = {
    ...view({ timeZone, generatedAt: Date.parse("2027-03-08T08:00:00Z"),
      ahead: [{ key: "lunch", title: "Family lunch", kind: "meeting", at: Date.parse("2027-03-09T11:00:00Z") }] }),
    weekRevision: revision,
    calendarDays: days.map(({ date, coverage, missingSources, disabled }) => ({ date, coverage, missingSources, disabled })),
  };
  return { outline, desk, preview };
}
