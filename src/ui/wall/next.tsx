import { useEffect, useState } from "react";
import { localDate } from "../day/earlier";
import { buildTimeline, clockAt, MIN_FREE_MS } from "../day/timeline";
import { useI18n } from "../i18n";
import type { useWallData } from "./use-wall-data";

const MAX_ROWS = 3;

export function WallNext({ desk }: { desk: ReturnType<typeof useWallData>["desk"] }) {
  const { t, time } = useI18n();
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
  const rows = buildTimeline(desk.data.today, desk.data.myDay?.items ?? [], clockAt(now)).rows
    .filter(row => row.end > now)
    .slice(0, MAX_ROWS);
  if (!rows.length) return <p className="wall-next-note">{t("wall.next.empty")}</p>;

  return <ul className="wall-next-list">
    {rows.map(row => (
      <li className="wall-next-row" key={row.type === "meeting" ? `meeting:${row.event.key}` : `free:${row.start}`}>
        <span className="wall-next-time">{t("meeting.span", {
          from: time(new Date(row.start)),
          to: time(new Date(row.end)),
        })}</span>
        <strong className="wall-next-title">{row.type === "meeting" ? row.event.title : t("wall.next.free")}</strong>
        {row.now && <span className="wall-next-current">{t("day.now")}</span>}
      </li>
    ))}
  </ul>;
}
