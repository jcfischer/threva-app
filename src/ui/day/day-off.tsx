import { useState } from "react";
import { useI18n, type TextKey } from "../i18n";
import type { DayOrder, DayRow } from "../queue/day-off";
import type { Entry } from "../queue/order";

const reasons: Record<DayRow["reason"], TextKey> = {
  pinned: "dayOff.pinned",
  urgent: "dayOff.urgent",
  deadline: "dayOff.deadline",
  personal: "dayOff.personal",
  unclassified: "dayOff.unknown",
  routine: "dayOff.routine",
  stale: "dayOff.stale",
};

export function DayOff({ order, showAll, toggle, queue, onPull }: {
  order: DayOrder;
  showAll: boolean;
  toggle: () => void;
  queue: readonly Entry[];
  onPull: (key: string) => void;
}) {
  const { t, tn } = useI18n();
  const [open, setOpen] = useState(false);
  const cards = new Set(queue.map(entry => entry.k));
  const list = (rows: DayRow[]) => <ol>{rows.map(row =>
    <li data-day-key={row.k} key={row.k}>
      {!row.inspect && cards.has(row.k)
        ? <button type="button" className="lk" onClick={() => { onPull(row.k); }}>{row.title}</button>
        : <span>{row.title}</span>}
      <small>{t(reasons[row.reason])}{row.inspect && <> · {t("dayOff.outside")}</>}</small>
    </li>,
  )}</ol>;
  const count = order.setAside.length;
  if (!count && !order.primary.length) return null;
  return <section className="day-off" aria-label={t("dayOff.title")}>
    <div className="day-off-top">
      <h2>{t("dayOff.title")}</h2>
      {count > 0 && <button type="button" className="btn quiet" aria-pressed={showAll} onClick={() => { setOpen(false); toggle(); }}>
        {t(showAll ? "dayOff.focus" : "dayOff.all")}
      </button>}
    </div>
    {order.primary.length > 0 && list(order.primary)}
    {count > 0 && <>
      <div className="day-off-foot">
        {showAll ? <b>{tn("dayOff.count", count)}</b> : <button type="button" className="lk" aria-expanded={open} onClick={() => { setOpen(!open); }}>{tn("dayOff.count", count)}</button>}
        <span>{t("dayOff.explanation")}</span>
      </div>
      {(open || showAll) && list(order.setAside)}
    </>}
  </section>;
}
