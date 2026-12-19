import type { DeskClient } from "@desk/client";
import { Preview } from "./preview";
import type { DeskView } from "@desk/types";
import { calendarReport, CalendarStatus, Occurrence } from "../calendar";
import type { DeskState } from "../queue/use-desk";
import { useI18n } from "../i18n";
import { SourceLink, SourceMark } from "../source-mark";
import { dateInZone, weekColumns, type WeekColumn } from "./columns";

export function WeekGrid({ columns, desk, onOpenRow }: { desk?: DeskView | null; columns: readonly WeekColumn[]; onOpenRow: (id: string) => void }) {
  const { t, locale } = useI18n();
  const heading = new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat(locale, { timeZone: desk?.timeZone, hour: "2-digit", minute: "2-digit" });
  const report = calendarReport(desk ?? null);
  const coverage = new Map(desk?.calendarDays?.map(row => [row.date, row.coverage]));
  return <><CalendarStatus report={report} /><div className="week-scroll" tabIndex={0} role="region" aria-label={t("week.label")}><div className="week-grid">
    {columns.map((column, index) => <section className={`week-day${index === 0 ? " today" : ""}`} key={column.date} data-week-date={column.date}>
      <h2>{heading.format(new Date(`${column.date}T12:00:00Z`))}{index === 0 && <span> · {t("week.today")}</span>}</h2>
      {column.events.map(event => <Occurrence event={event} className="week-event" key={event.key}><span className="tm">{event.kind === "all-day" ? t("day.allDay") : time.format(new Date(event.at))}</span> {event.title}</Occurrence>)}
      {(desk?.calendarDays ? coverage.get(column.date) !== "complete" : report.hasGap(column.date)) ? <p className="calendar-gap">{t("calendar.gap")}</p> : column.events.length === 0 && <p className="faint">{t("week.empty")}</p>}
      {column.rows.map(({ row, margin }) => <div className="week-item" key={row.id}>
        <button type="button" className="week-row" onClick={() => { onOpenRow(row.id); }}><span>{row.title}</span><SourceMark external={row.external} /><span className="week-margin">{margin}</span></button>
        <SourceLink external={row.external} className="source-link week-source" />
      </div>)}
    </section>)}
  </div></div><p className="faint">{t("week.hint")}</p></>;
}

export function WeekView({ state, onOpenRow, client, refresh }: { state: DeskState; client?: DeskClient; refresh?: () => void; onOpenRow: (id: string) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const { outline } = state;
  const today = outline?.date ?? state.view?.myDay?.date ?? dateInZone(state.view?.generatedAt ?? Date.now(), state.view?.timeZone);
  return <section aria-label={t("week.label")}>
    {outline === undefined && !state.error && <p role="status">{t("week.loading")}</p>}
    {state.error && <p role="alert">{t("week.deskFailed")}</p>}
    {outline === null && <p role="alert">{t("week.outlineFailed")}</p>}
    {client && refresh && <Preview client={client} state={state} refresh={refresh} />}
    <WeekGrid desk={state.view} columns={weekColumns(state.view, outline ?? null, today, i18n)} onOpenRow={onOpenRow} />
  </section>;
}
