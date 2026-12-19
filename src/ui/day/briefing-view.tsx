import type { DeskView } from "@desk/types";
import { useI18n } from "../i18n";
import type { DayOrder } from "../queue/day-off";
import type { Entry } from "../queue/order";
import { briefing } from "./briefing";
import { PreparedBriefing } from "./prepared";

function deadline(value: string | undefined, locale: string, timeZone?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(value)) return;
  const day = value.slice(0, 10);
  const date = new Date(day);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return;
  if (value === day) return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date);
  const instant = Date.parse(value);
  if (Number.isFinite(instant)) return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(instant);
}

export function BriefingView({ view, queue, now, order, onPull }: {
  view: DeskView;
  order?: DayOrder;
  queue: readonly Entry[];
  now: number;
  onPull: (key: string) => void;
}) {
  const { t, tn, locale } = useI18n();
  const { judgment, meeting, allDay, working, deferred, failed, unknown, stale, missing, calendarUnknown } = briefing(view, queue, now, order);
  const due = deadline(judgment?.dueAt, locale, view.timeZone);
  const timed = meeting !== undefined || (due && judgment?.dueAt?.includes("T"));
  const zone = timed && view.timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone ? view.timeZone : undefined;
  const list = new Intl.ListFormat(locale);
  const card = ({ title, key }: { title: string; key?: string }) => key
    ? <button type="button" aria-label={t("brief.open", { title })} onClick={() => { onPull(key); }}>{title}</button>
    : <b>{title}</b>;
  const quiet = !judgment && !meeting && !allDay.length && !working && !deferred && !calendarUnknown && !failed.length;
  return (
    <section className="day-brief" aria-label={t("brief.label")}>
      <div className="day-brief-head">
        <h2 className="eyebrow">{t("brief.label")}</h2>
        {zone && <span>{t("brief.zone", { zone })}</span>}
        {working > 0 && <details>
          <summary>{tn("brief.working", working)}</summary>
          <ul>{view.agents?.working.map((task, i) => <li key={i}>{task.title}</li>)}</ul>
        </details>}
      </div>
      {judgment && <div>
        <p>{t(judgment.plan ? `brief.${judgment.plan}` : "brief.attention")} {card(judgment)}</p>
        {due && <p>{t(judgment.dueFrom === "classifier" ? "brief.estimate" : "brief.due", { date: due })}</p>}
        {judgment.why && (judgment.why.length > 120
          ? <details key={judgment.key}><summary>{t("brief.why")}</summary>{judgment.why}</details>
          : <p className="day-brief-why">{judgment.why}</p>)}
      </div>}
      {allDay.length > 0 && <p>{t("brief.calendar", { time: t("day.allDay") })} <b>{list.format(allDay)}</b></p>}
      {meeting && <p>
        {t("brief.calendar", { time: new Intl.DateTimeFormat(locale, { timeZone: view.timeZone, weekday: "short", hour: "2-digit", minute: "2-digit" }).format(meeting.at) })} {card(meeting)}
      </p>}
      {deferred && <p>{t("brief.deferred")} <b>{deferred.title}</b> · {deferred.until}</p>}
      {quiet && <p>{t("brief.quiet")}</p>}
      <PreparedBriefing view={view} />
      {calendarUnknown && <p className="day-brief-gap" role="status">
        {stale.length > 0 && t("brief.stale", { sources: list.format(stale) })}{" "}
        {missing.length > 0 && t("brief.calendarSources", { sources: list.format(missing) })}{" "}
        {!stale.length && !missing.length && t("brief.calendarGap")}
      </p>}
      {(failed.length > 0 || unknown.length > 0) && <details>
        <summary>{t("brief.status")}</summary>
        {failed.length > 0 && <p>{t("brief.missing", { sources: list.format(failed) })}</p>}
        {unknown.length > 0 && <p>{t("calendar.unknown", { names: list.format(unknown) })}</p>}
      </details>}
    </section>
  );
}
