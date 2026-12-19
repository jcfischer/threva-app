import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { newRequestId, type DeskClient, type RequestId } from "@desk/client";
import type { EveningReview } from "@desk/evening";
import type { DeskView } from "@desk/types";
import { dateInZone } from "../calendar";
import { useI18n } from "../i18n";

interface Choice { taskId: string; id: RequestId }

type Warning = "evening.stale" | "follow.denied";
type Outcome = "follow.uncertain" | "evening.carried";

interface Controls {
  row: NonNullable<EveningReview["intentions"]>[number];
  choice: Choice | undefined;
  choose: (choice?: Choice) => void;
  busy: boolean;
  outcome: Outcome | undefined;
  confirm: (choice: Choice) => Promise<void>;
}

function CarryControls({ row, choice, choose, busy, outcome, confirm }: Controls) {
  const { t } = useI18n();
  if (row.carried) return <strong> · {t("evening.carried")}</strong>;
  if (!row.title || (row.status !== "outstanding" && row.status !== "missed")) return null;
  if (choice?.taskId !== row.taskId) {
    return <button type="button" className="btn" disabled={!!choice} onClick={() => {
      choose({ taskId: row.taskId, id: newRequestId() });
    }}>{t("evening.carry")}</button>;
  }
  return <div>
    <p>{t("evening.effect", { title: row.title })}</p>
    <button type="button" className="btn pri" disabled={busy || outcome === "evening.carried"} onClick={() => { void confirm(choice); }}>
      {t(outcome === "follow.uncertain" ? "follow.retry" : "evening.confirm")}
    </button>
    {!busy && !outcome && <button type="button" className="btn" onClick={() => { choose(); }}>{t("time.cancel")}</button>}
  </div>;
}

function Intentions({ review, client, refresh, warn }: {
  review: EveningReview; client: DeskClient; refresh: () => void; warn: (message?: Warning) => void;
}) {
  const { t } = useI18n();
  const [choice, setChoice] = useState<Choice>();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  const choose = (next?: Choice) => {
    warn();
    setOutcome(undefined);
    setChoice(next);
  };
  if (review.intentions === null) return <p>{t("evening.missing")}</p>;
  if (!review.intentions.length) return <p>{t("evening.empty")}</p>;

  const confirm = async ({ taskId, id }: Choice) => {
    if (busy) return;
    setBusy(true);
    const result = await client.carry({ taskId, version: review.version, confirmed: true }, id);
    setBusy(false);
    if (result.ok && result.data.day === review.day) {
      setOutcome("evening.carried");
      refresh();
    } else if (!result.ok && (result.status === 409 || result.status === 403)) {
      setChoice(undefined);
      setOutcome(undefined);
      warn(result.status === 409 ? "evening.stale" : "follow.denied");
      refresh();
    } else {
      setOutcome("follow.uncertain");
    }
  };
  return <>
    <ul>{review.intentions.map(row => <li key={row.taskId}>
      {row.title ?? t("evening.unavailable")} · {t(`evening.${row.status}`)}
      <CarryControls row={row} choice={choice} choose={choose} busy={busy} outcome={outcome} confirm={confirm} />
    </li>)}</ul>
    {outcome && <p role="status">{t(outcome)}</p>}
  </>;
}

const Carried = createContext<ReadonlySet<string>>(new Set());

export function CarryLabel({ id }: { id: string }) {
  const { t } = useI18n();
  return useContext(Carried).has(id) ? <small>{t("evening.yesterday")}</small> : null;
}

export function Evening({ client, desk, enabled, children }: { client: DeskClient; desk?: DeskView | null; enabled: boolean; children: ReactNode }) {
  const [review, setReview] = useState<EveningReview | null>();
  const [revision, setRevision] = useState(0);
  const day = desk && (desk.myDay?.date ?? dateInZone(desk.generatedAt, desk.timeZone));
  useLayoutEffect(() => () => { setReview(undefined); }, [client, day, enabled]);
  useEffect(() => {
    if (!enabled || !day) return;
    let live = true;
    void client.evening().then(result => {
      if (live) setReview(result.ok ? result.data : result.status === 403 ? undefined : null);
    });
    return () => { live = false; };
  }, [client, day, desk?.generatedAt, enabled, revision]);
  const visible = enabled && day && review?.day === day ? review : undefined;
  const { t } = useI18n();
  return <Carried.Provider value={new Set(visible?.carryOver.map(row => row.taskId))}>
    {enabled && review === null && <p role="status">{t("evening.failed")}</p>}
    {visible && desk && <Panel client={client} desk={desk} review={visible} refresh={() => { setRevision(n => n + 1); }} />}
    {children}
  </Carried.Provider>;
}

function Panel({ client, desk, review, refresh }: { client: DeskClient; desk: DeskView; review: EveningReview; refresh: () => void }) {
  const { t } = useI18n();
  const [warning, warn] = useState<Warning>();
  const { weekly } = review;
  const unknown = t("evening.unknown");
  const planned = new Set(desk.myDay?.items.map(item => item.task.id));
  const extra = review.carryOver.filter(row => !planned.has(row.taskId));
  return <section className="evening" aria-label={t("evening.title")}>
    {review.carryOver.length > 0 && <>
      <strong>{t("evening.yesterday")}</strong>
      {extra.map(row => <p key={row.taskId}>{row.title}</p>)}
      {extra.length < review.carryOver.length && <p>{t("evening.planned", { count: review.carryOver.length - extra.length })}</p>}
    </>}
    <details>
      <summary>{t("evening.title")} · {review.day}</summary>
      <Intentions key={review.version} review={review} client={client} refresh={refresh} warn={warn} />
      {warning && <p role="status">{t(warning)}</p>}
      <strong>{t("evening.week", { from: weekly.from, through: weekly.through })}</strong>
      <p>{t("evening.totals", { days: weekly.daysObserved, helped: weekly.helped ?? unknown, missed: weekly.missed ?? unknown, unknown: weekly.unknown ?? unknown })}</p>
      <p>{t("evening.upkeep", { minutes: weekly.upkeepMinutes ?? unknown })}</p>
    </details>
  </section>;
}
