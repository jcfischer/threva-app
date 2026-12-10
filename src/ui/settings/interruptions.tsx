import { useEffect, useId, useRef, useState } from "react";
import type { DeskClient } from "@desk/client";
import type { InterruptReasonView } from "@desk/types";
import { useI18n, type TextKey } from "../i18n";

const LABELS: Readonly<Record<string, TextKey>> = {
  "meeting.soon": "settings.interruptions.meetingSoon",
  "reminder.due": "settings.interruptions.reminderDue",
  "mail.meeting-today": "settings.interruptions.meetingToday",
  "mail.deadline-today": "settings.interruptions.deadlineToday",
  "mail.ranked": "settings.interruptions.ranked",
};

const rowKey = (row: Pick<InterruptReasonView, "code" | "target">) => JSON.stringify([row.code, row.target ?? null]);

export function InterruptionsSection({ client, onChange }: { client: DeskClient; onChange: () => void }) {
  const { t } = useI18n();
  const heading = useId();
  const [rows, setRows] = useState<InterruptReasonView[] | null>(null);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [readError, setReadError] = useState<string | null>(null);
  const [pending, setPending] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [message, setMessage] = useState<string | null>(null);
  const failure = (result: { message: string | null }) => result.message ?? t("error.network");
  const latest = useRef({ client, failure });
  latest.current = { client, failure };

  useEffect(() => {
    let live = true;
    const { client: api, failure: fail } = latest.current;
    void Promise.all([api.interruptions.list(), api.settings.vips()]).then(([list, vips]) => {
      if (!live) return;
      if (vips.ok) setNames(new Map(vips.data.vips.flatMap((vip) => (vip.label ? [[vip.address.toLowerCase(), vip.label] as const] : []))));
      if (list.ok) setRows(list.data.reasons);
      else setReadError(fail(list));
    });
    return () => { live = false; };
  }, []);

  const label = (row: InterruptReasonView) => {
    if (row.code === "mail.vip") return t("settings.interruptions.vip", { name: (row.target && names.get(row.target.toLowerCase())) ?? row.target ?? "" });
    const key = Object.hasOwn(LABELS, row.code) ? LABELS[row.code] : undefined;
    return key ? t(key) : row.code;
  };

  const without = <V,>(map: ReadonlyMap<string, V>, key: string) => { const next = new Map(map); next.delete(key); return next; };

  const flip = async (row: InterruptReasonView, on: boolean) => {
    const key = rowKey(row);
    if (pending.has(key)) return;
    setPending((now) => new Map(now).set(key, on));
    setMessage(null);
    const result = await client.interruptions.set({ code: row.code, ...(row.target !== undefined ? { target: row.target } : {}), on });
    setPending((now) => without(now, key));
    if (!result.ok) { setErrors((now) => new Map(now).set(key, failure(result))); return; }
    setErrors((now) => without(now, key));
    setRows(result.data.reasons);
    setMessage(result.data.message ?? null);
    onChange();
  };

  return (
    <section className="settings-section" aria-labelledby={heading}>
      <h2 id={heading}>{t("settings.interruptions")}</h2>
      <p className="faint">{t("settings.interruptions.sub")}</p>
      {rows === null
        ? <p className="faint" role={readError ? "alert" : undefined}>{readError ?? t("settings.loading")}</p>
        : <>
          <ul className="settings-list">
            {rows.map((row) => {
              const key = rowKey(row);
              const wanted = pending.get(key);
              const error = errors.get(key);
              const note = !row.available
                ? t("settings.interruptions.unavailable")
                : !row.on && row.setBy === "feedback" ? t("settings.interruptions.byFeedback") : null;
              return (
                <li key={key} className="settings-interruption">
                  <label className="settings-calendar">
                    <input type="checkbox" checked={wanted ?? row.on} disabled={!row.available || wanted !== undefined}
                      onChange={(event) => { void flip(row, event.target.checked); }} />
                    <span>{label(row)}{note && <small>{note}</small>}</span>
                  </label>
                  {error && <p className="settings-error" role="alert">{error}</p>}
                </li>
              );
            })}
          </ul>
          {message && <p className="faint" role="status">{message}</p>}
        </>}
    </section>
  );
}
