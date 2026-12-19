import type { PreparedUpdate } from "@the-metafactory/cortex/desk-api";
import type { DeskView } from "@desk/types";
import { validZone } from "@desk/attention";
import { arrayOf, oneOf, optional, time } from "@desk/validation";
import { shape, text } from "@desk/wall-strategy";
import { useI18n } from "../i18n";

const instant = (value: unknown) => time(value) && value <= 8640000000000000;
const validUpdate = shape<PreparedUpdate>({
  transition: oneOf({ overnight: true, "pre-wake": true, appointment: true, phase: true }),
  preparedAt: instant, morningAt: optional(instant), processing: oneOf({ snapshot: true }),
  changes: arrayOf(shape({ kind: oneOf({ fact: true }), key: text, title: text, at: instant, previousAt: optional(instant) })),
  held: arrayOf(shape({ key: text, title: text, reason: oneOf({ meeting: true, focus: true }) })),
  gaps: arrayOf(text),
});

export function PreparedBriefing({ view }: { view: DeskView }) {
  const { t, locale } = useI18n();
  const { prepared, timeZone } = view;
  if (!validUpdate(prepared) || !validZone(timeZone) || prepared.preparedAt > view.generatedAt) return null;
  const { transition, preparedAt, morningAt, gaps, held, changes } = prepared;
  const format = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "medium", timeStyle: "short" });
  const move = (previousAt: number, at: number) => {
    const from = format.format(previousAt);
    const to = format.format(at);
    if (from !== to) return { from, to };
    const exact = new Intl.DateTimeFormat(locale, {
      timeZone, year: "numeric", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "longOffset",
    });
    return { from: exact.format(previousAt), to: exact.format(at) };
  };
  const comparable = morningAt !== undefined && morningAt <= preparedAt && gaps.length === 0;
  return <details key={preparedAt}>
    <summary>{t(`prepared.${transition}`)} · {format.format(preparedAt)} · {timeZone}</summary>
    <p>{t("prepared.snapshot")}</p>
    {gaps.length > 0 && <p className="day-brief-gap">{t("brief.missing", { sources: new Intl.ListFormat(locale).format(gaps) })}</p>}
    {comparable ? <>
      <p>{t("prepared.since", { time: format.format(morningAt) })}</p>
      {changes.length === 0 ? <p>{t("prepared.empty")}</p> : <ul>{changes.map(change => <li key={change.key}>
        <b>{change.title}</b> {change.previousAt === undefined
          ? t("prepared.added", { time: format.format(change.at) })
          : t("prepared.moved", move(change.previousAt, change.at))}
      </li>)}</ul>}
    </> : <p>{t("prepared.noBaseline")}</p>}
    {held.length > 0 && <ul>{held.map(item => <li key={item.key}>{item.title} · {t(`prepared.${item.reason}`)}</li>)}</ul>}
  </details>;
}
