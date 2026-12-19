import { CarryLabel } from "./evening";
import type { DeskView, StudioList, StudioOutcome, TodayTask } from "@desk/types";
import { calendarReport, CalendarStatus, dateInZone, Occurrence, visibleEvents } from "../calendar";
import { PlanLabel } from "../day/day-off";
import { useI18n, type I18n, type TextKey } from "../i18n";
import { meetingCard, taskCard } from "../queue/around";
import type { Entry } from "../queue/order";
import { buildEarlier, type EarlierLine } from "./earlier";
import { clockAt, type Clock, type TimelineRow } from "./timeline";

const MINUTE = 60_000;
const SHOWN = 3;

const OUTCOME: Record<StudioOutcome, TextKey> = {
  decided: "studio.outcome.decided",
  shipped: "studio.outcome.shipped",
  dropped: "studio.outcome.dropped",
};

export function formatLength(i18n: Pick<I18n, "t">, ms: number): string {
  const total = Math.max(0, Math.round(ms / MINUTE));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return i18n.t("day.length.m", { m });
  return m === 0 ? i18n.t("day.length.h", { h }) : i18n.t("day.length.hm", { h, m });
}

function TaskChip({ task, queue, onPull }: { task: TodayTask; queue: readonly Entry[]; onPull?: (k: string) => void }) {
  const card = taskCard(queue, task.task.id);
  const pull = card && onPull ? () => onPull(card.k) : undefined;
  const Chip = pull ? "button" : "div";
  return (
    <Chip className="chip" type={pull ? "button" : undefined} onClick={pull}>
      <span>{task.task.title}</span><PlanLabel id={task.task.id} /><CarryLabel id={task.task.id} />
      <span className="faint">{task.areaTitle}</span>
    </Chip>
  );
}

function Happened({ line }: { line: EarlierLine }) {
  const { t, time } = useI18n();
  return (
    <div className={`line${line.ok ? "" : " failed"}`}>
      <span className="tm">{line.at === undefined ? "" : time(new Date(line.at))}</span>
      <span className="what">
        {line.kind === "done" ? line.text : <b>{line.text}</b>}
        {line.outcome && <span className="faint"> · {t(OUTCOME[line.outcome])}</span>}
      </span>
    </div>
  );
}

function HappenedList({ lines }: { lines: readonly EarlierLine[] }) {
  const { tn } = useI18n();
  const latest = lines.slice(-SHOWN);
  const rest = lines.slice(0, Math.max(0, lines.length - SHOWN));
  return (
    <>
      {latest.map((line) => <Happened key={line.key} line={line} />)}
      {rest.length > 0 && (
        <details className="more">
          <summary>{tn("day.earlier.more", rest.length)}</summary>
          {rest.map((line) => <Happened key={line.key} line={line} />)}
        </details>
      )}
    </>
  );
}

function EarlierToday({ lines }: { lines: readonly EarlierLine[] }) {
  const { t } = useI18n();
  if (lines.length === 0) return null;
  return (
    <div className="earlier" aria-label={t("day.earlier")}>
      <span className="eyebrow">{t("day.earlier")}</span>
      {lines.map((line) => <Happened key={line.key} line={line} />)}
    </div>
  );
}

function Row({ row, time, now, lines, queue, onPull }: { time: I18n["time"]; row: TimelineRow; now: number; lines: readonly EarlierLine[]; queue: readonly Entry[]; onPull?: (k: string) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const pill = row.now ? <span className="pill think">{t("day.now")}</span> : null;
  const happened = lines.length > 0 ? (
    <div className="happened">
      <HappenedList lines={lines} />
    </div>
  ) : null;
  if (row.type === "meeting") {
    const card = meetingCard(queue, row.event.key);
    const pull = card && onPull ? () => onPull(card.k) : undefined;
    const Slot = pull ? "button" : "div";
    const slot = (
      <Slot type={pull ? "button" : undefined} onClick={pull} className={`slot ev${row.past ? " past" : ""}${row.now ? " cur" : ""}`}>
        <span className="tm">{time(new Date(row.start))}</span>
        <span className="row">
          {pill}
          <span>
            <b>{row.event.title}</b> <span className="faint">{t("meeting.span", { from: time(new Date(row.start)), to: time(new Date(row.end)) })}</span>
          </span>
          {row.now && <span className="faint">{t("day.left", { length: formatLength(i18n, row.end - now) })}</span>}
        </span>
      </Slot>
    );
    return (
      <>
        {pull && slot}
        <Occurrence event={row.event}>{pull ? t("calendar.details") : slot}</Occurrence>
        {happened && <div className="slot happened-under"><span className="tm" />{happened}</div>}
      </>
    );
  }
  const free = t("day.free", { time: time(new Date(row.end)), length: formatLength(i18n, row.end - row.start) });
  return (
    <div className={`slot free${row.now ? " cur" : ""}${row.end <= now ? " past" : ""}`}>
      <span className="tm">{time(new Date(row.start))}</span>
      <div>
        <span className="row">
          {pill}
          <span className="faint">{row.now ? `${free} · ${t("day.left", { length: formatLength(i18n, row.end - now) })}` : free}</span>
        </span>
        {row.tasks.map((task) => <TaskChip key={task.task.id} task={task} queue={queue} onPull={onPull} />)}
        {happened}
      </div>
    </div>
  );
}

export function TimelineView({ view, studio = null, clock, queue = [], onPull, briefed }: { view: DeskView; briefed?: boolean; studio?: StudioList | null; clock?: Clock; queue?: readonly Entry[]; onPull?: (k: string) => void }) {
  const { t, locale } = useI18n();
  const formatter = new Intl.DateTimeFormat(locale, { timeZone: view.timeZone, hour: "2-digit", minute: "2-digit" });
  const time = (date: Date) => formatter.format(date);
  const report = calendarReport(view);
  const hasGap = (briefed ? report.partial : report.hasGap)(view.myDay?.date ?? dateInZone(view.generatedAt, view.timeZone));
  const c = clock ?? clockAt(Date.now());
  const today = visibleEvents(view, view.today);
  const { timeline, rows, block } = buildEarlier({ ...view, today }, studio, c);
  const starts = today.filter(event => event.kind === "reminder" || (event.kind === "meeting" && (event.end === undefined || event.end <= event.at)));
  return (
    <section className="rail timeline" aria-label={t("day.label")}>
      <span className="eyebrow">{t("day.label")}</span>
      <CalendarStatus report={report} briefed={briefed} />
      {hasGap && <p className="calendar-gap">{t("calendar.gap")}</p>}
      <EarlierToday lines={block} />
      {[...timeline.allDay, ...starts].map(event => (
        <Occurrence key={event.key} event={event}>
          <span className="slot ev">
            <span className="tm">{event.kind === "all-day" ? t("day.allDay") : time(new Date(event.at))}</span>
            <b>{event.title}</b>
          </span>
        </Occurrence>
      ))}
      {timeline.empty ? (
        !starts.length && <p className="sub">{t("day.empty")}</p>
      ) : (
        timeline.rows.map((row, i) => (
          <Row time={time} key={`${row.type}:${row.start}:${row.type === "meeting" ? row.event.key : ""}`} row={row} now={c.now} lines={rows[i] ?? []} queue={queue} onPull={onPull} />
        ))
      )}
      {timeline.unplaced.length > 0 && (
        <div className="slot free">
          <span className="tm" />
          <div>
            <span className="faint">{t("day.stillOpen")}</span>
            {timeline.unplaced.map((task) => <TaskChip key={task.task.id} task={task} queue={queue} onPull={onPull} />)}
          </div>
        </div>
      )}
    </section>
  );
}
