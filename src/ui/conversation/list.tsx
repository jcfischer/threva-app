import { useEffect, useRef, useState } from "react";
import type { DeskClient } from "@desk/client";
import type { ConversationState, ExchangeLine, OverviewRow } from "@desk/types";
import { useI18n } from "../i18n";
import { MarkdownLine } from "../markdown";
import { timeout, type Schedule } from "./use-conversation";
import { useOverview } from "./use-overview";

export const SEARCH_MS = 300;

const STATUS = { working: "conversation.status.working", waiting: "conversation.status.waiting", idle: "conversation.status.idle" } as const;
const SHELVES = [["current", "conversations.current"], ["archived", "conversations.archived"]] as const;

function Row({ row, searching, assistantName, onOpen }: { row: OverviewRow; searching: boolean; assistantName: string; onOpen: (id: string) => void }) {
  const { t, locale } = useI18n();
  const { conversation, latest, match } = row;
  const shown: ExchangeLine | null = searching && match ? match : latest;
  const day = new Date(conversation.activity.lastAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  return <li>
    <button type="button" className="conversations-row" data-conversation={conversation.id} onClick={() => { onOpen(conversation.id); }}>
      <strong>{conversation.pinned && <span className="conversations-pin">{t("conversations.pinned")} · </span>}{conversation.title}</strong>
      <span className="conversations-line">{shown ? <>{t("conversations.who", { who: shown.who === "principal" ? t("conversation.you") : assistantName })}<MarkdownLine text={shown.text} /></> : t("conversations.noMessages")}</span>
      <small className="faint">{t(STATUS[conversation.activity.status])} · {day}{conversation.policy === "local" && ` · ${t("conversations.localOnly")}`}</small>
    </button>
  </li>;
}

export function ConversationsView({ client, assistantName, active, onOpen, schedule = timeout }: {
  client: DeskClient;
  assistantName?: string | null;
  active: boolean;
  onOpen: (id: string) => void;
  schedule?: Schedule;
}) {
  const { t } = useI18n();
  const [shelf, setShelf] = useState<ConversationState>("current");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) setRevision((n) => n + 1);
    wasActive.current = active;
  }, [active]);
  useEffect(() => schedule(SEARCH_MS, () => { setQuery(search.trim()); }), [search, schedule]);
  const overview = useOverview(client, shelf, query, revision);
  const searching = query.length > 0;
  const name = assistantName ?? t("conversation.assistant");
  const failure = overview.error
    ? overview.loaded ? t("conversations.stale") : t("conversations.unloaded", { error: overview.error.message ?? t("conversations.unanswered") })
    : null;
  const empty = searching ? "conversations.noMatch" : shelf === "archived" ? "conversations.noArchived" : "conversations.noCurrent";
  return <section className="conversations" aria-label={t("conversations.label")}>
    <div className="conversations-tools">
      <input type="search" aria-label={t("conversations.search")} placeholder={t("conversations.searchHint")} value={search} maxLength={200} onChange={(e) => { setSearch(e.target.value); }} />
      <div className="seg" role="group" aria-label={t("conversations.shelf")}>
        {SHELVES.map(([key, label]) => <button type="button" key={key} aria-pressed={shelf === key} onClick={() => { setShelf(key); }}>{t(label)}</button>)}
      </div>
    </div>
    {failure && <div className="conversations-alert" role="alert">
      <p>{failure}</p>
      <button type="button" className="btn" onClick={overview.retry}>{t("conversations.retry")}</button>
    </div>}
    {overview.rows.length > 0 && <ul className="conversations-rows">
      {overview.rows.map((row) => <Row key={row.conversation.id} row={row} searching={searching} assistantName={name} onOpen={onOpen} />)}
    </ul>}
    {overview.loaded && overview.rows.length === 0 && !overview.error && !overview.loading && <p className="faint">{t(empty)}</p>}
    {overview.loading && !overview.loaded && <p className="faint" role="status">{t("conversations.loading")}</p>}
    {overview.olderFailed && <p className="faint" role="alert">{t("conversations.olderFailed")}</p>}
    {overview.next && !overview.loading && <button type="button" className="btn quiet conversations-more" onClick={() => { void overview.more(); }}>{t("conversations.more")}</button>}
  </section>;
}
