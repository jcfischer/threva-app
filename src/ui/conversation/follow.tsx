import { useEffect, useState } from "react";
import { newRequestId, type DeskClient, type RequestId } from "@desk/client";
import type { ConversationMeta } from "@desk/types";
import type { FollowPreview, FollowReceipt } from "@desk/follow";
import { useI18n, type TextKey } from "../i18n";

export function canOffer(conversation: ConversationMeta) {
  return conversation.state === "current" && conversation.policy === "local" &&
    conversation.origin.kind === "web" && /^desk-card:reminder:\d+$/.test(conversation.origin.ref ?? "");
}

function when(at: number, locale: string, timeZone?: string) {
  return new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "short", timeStyle: "short" }).format(at);
}

function Receipt({ row, zone }: { row: FollowReceipt; zone?: string }) {
  const { t, locale } = useI18n();
  const at = when(row.verifiedAt ?? row.checkAt, locale, zone);
  const key = row.status === "created" ? "follow.created" : row.status === "existing" ? "follow.existing" :
    row.due ? "follow.due" : "follow.pending";
  return <span>{t(key, { at })}</span>;
}

export function DayReceipts({ client, snapshot, zone, onOpen }: {
  client: DeskClient; snapshot: number; zone?: string; onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<FollowReceipt[] | null>([]);
  useEffect(() => {
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      clearTimeout(timer);
      const current = ++generation;
      const result = await client.receipts();
      if (current !== generation) return;
      const next = result.ok ? result.data.receipts : result.status === 403 ? [] : null;
      setRows(next);
      let delay = next ? Infinity : 30000;
      for (const row of next ?? []) {
        if (!row.due && (row.status === "pending" || row.status === "unknown")) {
          delay = Math.min(delay, Math.max(1000, row.checkAt - Date.now()));
        }
      }
      if (Number.isFinite(delay)) timer = setTimeout(() => { void refresh(); }, delay);
    };
    const visible = () => { if (document.visibilityState !== "hidden") void refresh(); };
    document.addEventListener("visibilitychange", visible);
    void refresh();
    return () => {
      generation++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [client, snapshot]);
  if (!rows) return <p role="status">{t("follow.failed")}</p>;
  const group = (due: boolean) => rows.filter(row => row.due === due).map(row =>
    <p key={row.requestId}><Receipt row={row} zone={zone} />{" "}
      <button type="button" className="btn" onClick={() => { onOpen(row.conversationId); }}>{t("follow.open")} · {row.requestId.slice(0, 8)}</button>
    </p>);
  return rows.length ? <section aria-label={t("follow.receipts")}>
    {group(true)}
    {rows.some(row => !row.due) && <details><summary>{t("follow.receipts")}</summary>{group(false)}</details>}
  </section> : null;
}

interface Proposal { preview: FollowPreview; requestId: RequestId }

export function FollowTask({ client, id }: { client: DeskClient; id: string }) {
  const { t, locale } = useI18n();
  const [minutes, setMinutes] = useState(60);
  const [proposal, setProposal] = useState<Proposal>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TextKey>();
  const [receipt, setReceipt] = useState<FollowReceipt>();
  const preview = proposal?.preview;
  async function submit() {
    if (busy) return;
    setBusy(true);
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
      const recovered = current.ok && current.data.receipts.find(row => row.requestId === proposal.requestId && row.conversationId === id && row.checkAt === checkAt);
      if (recovered && recovered.status !== "pending") setReceipt(recovered);
      else setError("follow.uncertain");
    } else setError("follow.failed");
    setBusy(false);
  }
  if (receipt) return <p role="status"><Receipt row={receipt} zone={preview?.timeZone} /></p>;
  return <section className="card" aria-label={t("follow.action")}>
    {preview ? <>
      <strong>{preview.title}</strong>
      <p>{t(preview.existing ? "follow.reuse" : "follow.effect")}</p>
      {preview.dueDate && <p>{t("follow.deadline", { date: preview.dueDate })}</p>}
      <p>{t("follow.review", { at: when(preview.checkAt, locale, preview.timeZone), zone: preview.timeZone })}</p>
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
