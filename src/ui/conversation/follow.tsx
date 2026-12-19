import { useEffect, useMemo, useState } from "react";
import { newRequestId, type DeskClient, type RequestId } from "@desk/client";
import type { ConversationMeta } from "@desk/types";
import { matchesReceipt, type FollowPreview, type FollowReceipt } from "@desk/follow";
import { useI18n, type TextKey } from "../i18n";

export function canOffer(conversation: ConversationMeta) {
  return conversation.state === "current" && conversation.policy === "local" &&
    conversation.origin.kind === "web" && /^desk-card:reminder:\d+$/.test(conversation.origin.ref ?? "");
}

function useFormatter(timeZone?: string) {
  const { locale } = useI18n();
  return useMemo(() => new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "short", timeStyle: "short" }), [locale, timeZone]);
}

function Receipt({ row, formatter }: { row: FollowReceipt; formatter: Intl.DateTimeFormat }) {
  const { t } = useI18n();
  const at = formatter.format(row.verifiedAt ?? row.checkAt);
  const key = row.status === "created" ? "follow.created" : row.status === "existing" ? "follow.existing" :
    row.due ? "follow.due" : "follow.pending";
  return <span>{t(key, { at })}</span>;
}

function useReceipts(client: DeskClient, snapshot?: number, initial?: FollowReceipt) {
  const [rows, setRows] = useState<FollowReceipt[]>(initial ? [initial] : []);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (next: FollowReceipt[] | null) => {
      let delay = next ? Infinity : 30000;
      for (const row of next ?? []) {
        if (!row.due && (row.status === "pending" || row.status === "unknown")) {
          delay = Math.min(delay, Math.max(1000, row.checkAt - Date.now()));
        }
      }
      if (Number.isFinite(delay)) timer = setTimeout(() => { void refresh(); }, delay);
    };
    async function refresh() {
      clearTimeout(timer);
      const current = ++generation;
      const result = await client.receipts();
      if (current !== generation) return;
      const rows = result.ok ? result.data.receipts : result.status === 403 ? [] : null;
      const next = initial && rows ? rows.filter(row => matchesReceipt(row, initial, initial.requestId)) : rows;
      setFailed(next === null);
      if (next) setRows(next);
      schedule(next);
    }
    const visible = () => { if (document.visibilityState !== "hidden") void refresh(); };
    document.addEventListener("visibilitychange", visible);
    if (initial) schedule([initial]);
    else void refresh();
    return () => {
      generation++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [client, snapshot, initial]);
  return { rows, failed };
}

export function DayReceipts({ client, snapshot, zone, onOpen }: {
  client: DeskClient; snapshot: number; zone?: string; onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const { rows, failed } = useReceipts(client, snapshot);
  const formatter = useFormatter(zone);
  const [expanded, setExpanded] = useState(false);
  if (failed) return <p role="status">{t("follow.failed")}</p>;
  const group = (due: boolean) => rows.filter(row => row.due === due).map(row =>
    <p key={row.requestId}><Receipt row={row} formatter={formatter} />{" "}
      <button type="button" className="btn" onClick={() => { onOpen(row.conversationId); }}>{t("follow.open")} · {row.requestId.slice(0, 8)}</button>
    </p>);
  return rows.length ? <section aria-label={t("follow.receipts")}>
    {group(true)}
    {rows.some(row => !row.due) && <details open={expanded} onToggle={event => { setExpanded(event.currentTarget.open); }}>
      <summary>{t("follow.receipts")}</summary>
      {expanded && group(false)}
    </details>}
  </section> : null;
}

function FollowStatus({ client, initial, formatter, retry }: {
  client: DeskClient; initial: FollowReceipt; formatter: Intl.DateTimeFormat; retry: () => void;
}) {
  const { t } = useI18n();
  const { rows, failed } = useReceipts(client, undefined, initial);
  const row = rows.at(0);
  const pending = row?.status === "pending";
  return <>
    <p role="status">{failed ? t("follow.failed") : row ? <Receipt row={row} formatter={formatter} /> : t("follow.unavailable")}</p>
    {pending && <>
      <p role="alert">{t("follow.uncertain")}</p>
      <button className="btn pri" type="button" onClick={retry}>{t("follow.retry")}</button>
    </>}
  </>;
}

interface Proposal { preview: FollowPreview; requestId: RequestId }

export function FollowTask({ client, id }: { client: DeskClient; id: string }) {
  const { t } = useI18n();
  const [minutes, setMinutes] = useState(60);
  const [proposal, setProposal] = useState<Proposal>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TextKey>();
  const [receipt, setReceipt] = useState<FollowReceipt>();
  const preview = proposal?.preview;
  const formatter = useFormatter(preview?.timeZone);
  async function submit() {
    if (busy) return;
    setBusy(true);
    setReceipt(undefined);
    setError(undefined);
    const checkAt = preview?.checkAt ?? Date.now() + minutes * 60000;
    const result = await client.follow({ conversationId: id, checkAt, ...(preview && { version: preview.version }) }, proposal?.requestId ?? newRequestId());
    if (result.ok) {
      if ("preview" in result.data) setProposal({ preview: result.data.preview, requestId: newRequestId() });
      else setReceipt(result.data.receipt);
    } else if (result.status === 403 || result.status === 409 || result.status === 400) {
      setProposal(undefined);
      setError(result.status === 403 ? "follow.denied" : "follow.stale");
    } else if (proposal) {
      const current = await client.receipts();
      const recovered = current.ok && current.data.receipts.find(row => matchesReceipt(row, { conversationId: id, checkAt }, proposal.requestId));
      if (recovered) setReceipt(recovered);
      else setError("follow.uncertain");
    } else setError("follow.failed");
    setBusy(false);
  }
  if (receipt) return <FollowStatus client={client} initial={receipt} formatter={formatter} retry={() => { void submit(); }} />;
  return <section className="card" aria-label={t("follow.action")}>
    {preview ? <>
      <strong>{preview.title}</strong>
      <p>{t(preview.existing ? "follow.reuse" : "follow.effect")}</p>
      {preview.dueDate && <p>{t("follow.deadline", { date: preview.dueDate })}</p>}
      <p>{t("follow.review", { at: formatter.format(preview.checkAt), zone: preview.timeZone })}</p>
    </> : <label>{t("follow.after")} <select disabled={busy} value={minutes} onChange={event => { setMinutes(Number(event.target.value)); }}>
      {[15, 60, 180].map(value => <option key={value} value={value}>{t("follow.minutes", { count: value })}</option>)}
    </select></label>}
    {error && <p role="alert">{t(error)}</p>}
    <div className="row">
      <button className="btn pri" type="button" disabled={busy} onClick={() => { void submit(); }}>
        {t(error === "follow.uncertain" ? "follow.retry" : preview ? "follow.confirm" : "follow.action")}
      </button>
      {preview && !error && <button className="btn" type="button" disabled={busy} onClick={() => { setProposal(undefined); }}>{t("time.cancel")}</button>}
    </div>
  </section>;
}
