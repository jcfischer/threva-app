import { WallLink } from "./item-link";
import { useEffect, useState } from "react";
import type { DeskView } from "@desk/types";
import { localDate } from "../day/earlier";
import { buildTimeline, clockAt, MIN_FREE_MS, type TimelineRow } from "../day/timeline";
import { useI18n } from "../i18n";
import type { useWallData } from "./use-wall-data";

const MAX_ROWS = 3;

function aheadRows({ today, ahead = [] }: DeskView, now: number): TimelineRow[] {
  const seen = new Set(today.map(event => event.key));
  const meetings = ahead.flatMap((event): Extract<TimelineRow, { type: "meeting" }>[] => {
    const { at: start, end } = event;
    if (event.kind !== "meeting" || end === undefined || !(end > start && end > now)) return [];
    return [{ type: "meeting", event, start, end, past: false, now: start <= now }];
  }).sort((a, b) => a.start - b.start || a.end - b.end);

  const rows: TimelineRow[] = [];
  for (const row of meetings) {
    if (seen.has(row.event.key)) continue;
    seen.add(row.event.key);
    rows.push(row);
    if (rows.length === MAX_ROWS) break;
  }
  return rows;
}

export function WallNext({ desk }: { desk: ReturnType<typeof useWallData>["desk"] }) {
  const { t, time, date } = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => { setNow(Date.now()); };
    let next = now - now % 60_000 + 60_000;
    for (const event of desk.data?.today ?? []) {
      if (event.kind !== "meeting" || !event.end) continue;
      for (const at of [event.at - MIN_FREE_MS + 1, event.at, event.end]) {
        if (at > now && at < next) next = at;
      }
    }
    for (const event of desk.data?.ahead ?? []) {
      if (event.kind !== "meeting" || !event.end) continue;
      for (const at of [event.at, event.end]) {
        if (at > now && at < next) next = at;
      }
    }
    const timer = setTimeout(tick, Math.max(0, next - Date.now()));
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [desk, now]);

  if (desk.status === "unavailable") return <p className="wall-next-note">{t("wall.next.unavailable")}</p>;
  if (desk.status !== "ready" || localDate(desk.lastSuccess) !== localDate(now)) {
    return <p className="wall-next-note">{t("wall.next.checking")}</p>;
  }
  const todayRows = buildTimeline(desk.data.today, desk.data.myDay?.items ?? [], clockAt(now)).rows
    .filter(row => row.end > now)
    .slice(0, MAX_ROWS);
  const showDates = todayRows.length === 0;
  const rows = showDates ? aheadRows(desk.data, now) : todayRows;
  if (!rows.length) return <p className="wall-next-note">{t("wall.next.empty")}</p>;

  return <ul className="wall-next-list">
    {rows.map(row => {
      const start = new Date(row.start);
      const span = t("meeting.span", { from: time(start), to: time(new Date(row.end)) });
      const content = <span className="wall-next-content">
        <span className="wall-next-time">{showDates ? t("wall.next.datedSpan", { date: date(start), span }) : span}</span>
        <strong className="wall-next-title">{row.type === "meeting" ? row.event.title : t("wall.next.free")}</strong>
        {row.now && <span className="wall-next-current">{t("day.now")}</span>}
      </span>;
      return <li className="wall-next-row" key={row.type === "meeting" ? `meeting:${row.event.key}:${row.start}` : `free:${row.start}`}>
        {row.type === "meeting" ? <WallLink view="meeting" id={row.event.key} at={row.event.at}>{content}</WallLink> : content}
      </li>;
    })}
  </ul>;
}
