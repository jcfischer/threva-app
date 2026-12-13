import { useEffect, useRef, useState } from "react";
import type { DeskAgents, DeskItem, DeskView } from "@desk/types";
import { AgentCard } from "../cards/queue-cards";
import { useI18n } from "../i18n";
import type { Entry } from "../queue/order";

type Waiting = Extract<Entry, { type: "agent" }>;

function waitingRows(queue: readonly Entry[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  const rows: Waiting[] = [];
  for (const entry of queue) {
    if (entry.type !== "agent") continue;
    if (seen.has(entry.k)) duplicates.add(entry.k);
    seen.add(entry.k);
    const kind = entry.item.kind;
    if (kind === "agent-blocked" || kind === "agent-failed" || kind === "escalation") rows.push(entry);
  }
  return { rows: rows.filter(row => !duplicates.has(row.k)), ambiguous: rows.some(row => duplicates.has(row.k)) };
}

function CardDialog({ item, back }: { item: DeskItem; back: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => { node?.close(); };
  }, []);
  return <dialog ref={dialog} aria-label={item.title} className="waiting-dialog"
    onClose={event => { if (!event.currentTarget.open) back(); }}
    onKeyDown={event => { event.stopPropagation(); }}>
    <button type="button" className="btn" onClick={() => { dialog.current?.close(); }}>{t("footer.waiting.back")}</button>
    <AgentCard item={item} />
  </dialog>;
}

function AvailableCard({ item }: { item: DeskItem }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(false);
  const kind = item.kind === "escalation" ? "escalation" : item.kind === "agent-blocked" ? "agent-blocked" : "agent-failed";
  return <>
    <button type="button" className="slot" aria-haspopup="dialog" onClick={() => { setSelected(true); }}>
      <span><b>{item.title}</b> · {t(`wall.kind.${kind}`)}</span>
      <span className="faint">{item.why}</span>
    </button>
    {selected && <CardDialog item={item} back={() => { setSelected(false); }} />}
  </>;
}

function WaitingRow({ item, failed }: { item: DeskItem; failed: boolean }) {
  const { t } = useI18n();
  const notice = failed || (item.freshness && item.freshness !== "fresh" && item.freshness !== "stale")
    ? t("delegated.unavailable") : item.freshness === "stale" ? t("delegated.stale") : null;
  return <li>
    {notice ? <span role="status">{item.title} · {notice}</span> :
      <AvailableCard key={JSON.stringify([item.kind, item.source, item.sourceRevision, item.since])} item={item} />}
  </li>;
}

export function WaitingCards({ agents, queue, sources, stale, defaultOpen }: {
  agents: DeskAgents;
  queue: readonly Entry[];
  sources: DeskView["sources"];
  stale: boolean;
  defaultOpen: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const { rows, ambiguous } = waitingRows(queue);
  const failed = new Set(sources?.filter(source => !source.ok).map(source => source.id));
  const summary = <><b>{t("footer.delegated")}</b> <span className="faint">{agents.line}</span></>;
  if (stale) return <><span>{summary}</span><span role="status">{t("delegated.stale")}</span></>;
  if (!agents.waiting && !rows.length && !ambiguous) return <span>{summary}</span>;
  return <>
    <button type="button" className="waiting-toggle" aria-expanded={open} onClick={() => { setOpen(!open); }}>
      {summary} <span>{open ? t("footer.delegated.hide") : t("footer.waiting.show")}</span>
    </button>
    {(agents.waiting !== rows.length || ambiguous) && <span role="status">{t("footer.waiting.partial")}</span>}
    {open && rows.length > 0 && <ul className="plain waiting-list" aria-label={t("footer.waiting.title")}>
      {rows.map(({ item, k }) => <WaitingRow key={k} item={item} failed={failed.has(item.source)} />)}
    </ul>}
  </>;
}
