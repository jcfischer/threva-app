import { useRef, useState } from "react";
import type { MyDayOutline, OutlineRow } from "@desk/types";
import type { WeekPreview } from "@desk/week-preview";
import { useI18n } from "../i18n";

interface Leaf { task: OutlineRow; path: string }
type Entry = WeekPreview["suggestions"][number] | WeekPreview["held"][number];

export function previewLeaves(data: WeekPreview, outline: MyDayOutline) {
  const leaves = new Map<string, Leaf>();
  const hidden = new Set(outline.studioProjects?.filter(project => project.state !== "active").map(project => project.id));
  if (outline.studioStatus === "unavailable") for (const task of outline.studioTasks ?? []) hidden.add(task.id);
  function visit(task: OutlineRow, path: string[]) {
    if (task.done || hidden.has(task.id) || Object.hasOwn(outline.handoffs ?? {}, task.id)) return;
    if (task.children.length) {
      for (const child of task.children) visit(child, [...path, task.title]);
    } else if (!task.startDate && !task.dueDate && !task.external) leaves.set(task.id, { task, path: path.join(" › ") });
  }
  for (const area of outline.outline.children) visit(area, []);
  if (data.held.some(row => !leaves.has(row.id)) || data.suggestions.some(row => leaves.get(row.id)?.task.estimateMinutes !== row.minutes)) return;
  return leaves;
}

const reasons = {
  manual: "everything.priorityManual", due: "everything.priorityDue", balance: "everything.priorityBalance",
  focus: "everything.priorityFocus", fits: "week.fits",
} as const;

function PreviewItem({ entry, leaf, heading }: { entry: Entry; leaf: Leaf; heading: (date: string) => string }) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const suggested = "date" in entry;
  return <li className="row">
    {suggested && <strong>{heading(entry.date)}</strong>}
    {!hidden && <>
      <button className="week-row" type="button" ref={button} aria-expanded={open} onClick={() => { setOpen(!open); }}>{leaf.task.title}</button>
      <span className="sub">{suggested
        ? [t("week.minutes", { minutes: entry.minutes }), ...entry.reasons.map(reason => t(reasons[reason]))].join(" · ")
        : t(`week.hold.${entry.reason}`)}</span>
    </>}
    {suggested && <button type="button" className="btn" onClick={() => { setOpen(false); setHidden(!hidden); }}>
      {t(hidden ? "week.restore" : "week.hide")}
    </button>}
    {open && <div className="card">
      <strong>{leaf.path}</strong>
      {leaf.task.note && <p>{leaf.task.note}</p>}
      <button type="button" className="btn" onClick={() => { setOpen(false); button.current?.focus(); }}>{t("conversation.back")}</button>
    </div>}
  </li>;
}

export function PreviewItems({ data, leaves }: { data: WeekPreview; leaves: Map<string, Leaf> }) {
  const { t, locale } = useI18n();
  const format = new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  const heading = (date: string) => format.format(Date.parse(date));
  const item = (entry: Entry) => {
    const leaf = leaves.get(entry.id);
    return leaf && <PreviewItem key={entry.id} entry={entry} leaf={leaf} heading={heading} />;
  };
  return <>
    <p>{t("week.intro")}</p>
    {!data.complete && <p className="calendar-gap">{t("week.partial")} {data.gaps.map(gap => t(`week.gap.${gap}`)).join(" · ")}</p>}
    <div className="preview-days">
      {data.days.map(day => <div key={day.date} data-preview-date={day.date}>
        <strong>{heading(day.date)}</strong>
        <div>{day.dayOff ? t("week.off") : day.remainingMinutes === null ? t("week.unknown") : t("week.minutes", { minutes: day.remainingMinutes })}</div>
        {day.gaps.length > 0 && <div className="calendar-gap">{day.gaps.map(gap => t(`week.gap.${gap}`)).join(" · ")}</div>}
        {day.missingSources.map(({ source, reason }) => <div key={JSON.stringify([source, reason])}>{[source, t(`week.${reason}`)].filter(Boolean).join(" · ")}</div>)}
      </div>)}
    </div>
    <strong>{t("week.suggested")}</strong>
    {data.suggestions.length ? <ul>{data.suggestions.map(item)}</ul> : <p>{t("week.none")}</p>}
    {data.held.length > 0 && <><strong>{t("week.held")}</strong>
      {data.held.some(entry => entry.reason === "duration") && <p>{t("week.estimateHint")}</p>}
      <ul>{data.held.map(item)}</ul></>}
  </>;
}
