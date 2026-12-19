import { memo, useState } from "react";
import type { DeskClient } from "@desk/client";
import type { ConversationEntry, ConversationMeta } from "@desk/types";
import { useI18n, type I18n } from "../i18n";
import { LinkedWork } from "./linked-work";
import { ExchangeActions } from "./actions";
import { FollowTask, canOffer } from "./follow";
import { Markdown } from "../markdown";
import { isPending, saidCount, timeout, useConversation, type Schedule, type Sent } from "./use-conversation";
import { eventSource, type OpenStream } from "./stream";

const HIDDEN_KINDS = new Set([
  "cortex.tool-activity",
  "cortex.tool-started",
  "cortex.continuation",
  "cortex.proposal",
  "cortex.creation",
  "cortex.grant",
  "cortex.decision",
  "cortex.imported-turn",
]);

type Line =
  | { key: string; kind: "message"; who: "you" | "assistant"; text: string }
  | { key: string; kind: "failure"; id: string; error: string };

export function lines(entries: readonly ConversationEntry[]): Line[] {
  return entries.flatMap((entry): Line[] => {
    if (HIDDEN_KINDS.has(entry.kind)) return [];
    if (entry.role === "assistant" && entry.error) return [{ key: entry.id, kind: "failure", id: entry.id, error: entry.error }];
    if (entry.role === "user" && entry.text) return [{ key: entry.id, kind: "message", who: "you", text: entry.text }];
    if (entry.role === "assistant" && entry.text) return [{ key: entry.id, kind: "message", who: "assistant", text: entry.text }];
    return [];
  });
}

const STATUS = { working: "conversation.status.working", waiting: "conversation.status.waiting", idle: "conversation.status.idle" } as const;

function statusLine(t: I18n["t"], status: ConversationMeta["activity"]["status"]): string {
  return t(STATUS[status]);
}

const MessageLine = memo(function MessageLine({ who, text, name }: { who: "you" | "assistant"; text: string; name: string }) {
  return <article className={`conversation-msg ${who}`}>
    <span className="faint">{name}</span>
    {who === "assistant" ? <div className="conversation-answer"><Markdown text={text} /></div> : <p>{text}</p>}
  </article>;
});

function Compose({ archived, sending, onSend }: { archived: boolean; sending: boolean; onSend: (text: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const submit = async () => {
    if (archived || sending) return;
    const typed = text.trim();
    if (await onSend(typed)) setText((current) => (current.trim() === typed ? "" : current));
  };
  return <div className="conversation-compose">
    <textarea
      aria-label={t("conversation.message")}
      value={text}
      disabled={archived}
      onChange={(e) => { setText(e.target.value); }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          void submit();
        }
      }}
    />
    <button type="button" className="btn pri" disabled={archived || sending || !text.trim()} onClick={() => { void submit(); }}>{t("conversation.send")}</button>
  </div>;
}

export function ConversationScreen({ canFollow, client, id, assistantName, onBack, schedule = timeout, openStream = eventSource }: {
  client: DeskClient;
  canFollow?: boolean;
  id: string;
  assistantName?: string | null;
  onBack: () => void;
  schedule?: Schedule;
  openStream?: OpenStream;
}) {
  const { t } = useI18n();
  const c = useConversation(client, id, schedule, openStream);
  const back = <div className="desk-bar"><button type="button" className="btn quiet" onClick={onBack}>{t("conversation.back")}</button></div>;
  const readAlert = c.readError ? <p className="faint" role="alert">{c.readError.message ?? t("conversation.unreadable")}</p> : null;
  if (!c.detail) {
    return <section className="conversation" aria-label={t("conversation.label")}>
      {back}
      {readAlert ?? <p className="faint" role="status">{t("conversation.opening")}</p>}
    </section>;
  }
  const { conversation } = c.detail;
  const archived = conversation.state === "archived";
  const you = t("conversation.you");
  const name = assistantName ?? t("conversation.assistant");
  const shown = lines(c.entries);
  const last = shown.at(-1);
  const question = shown.findLast(line => line.kind === "message" && line.who === "you");
  const retryable = last?.kind === "failure" && !archived ? last.id : null;
  const unsentLines = (item: Sent) => <div key={`sent:${item.inputId}`} className="conversation-sent">
    {saidCount(c.entries, item.text) <= item.before && <MessageLine who="you" text={item.text} name={you} />}
    {isPending(item.status) && <p className="faint conversation-pending" role="status">{t(item.status === "queued" ? "conversation.pending.queued" : "conversation.pending.placed")}</p>}
  </div>;
  return <section className="conversation" aria-label={t("conversation.label")}>
    {back}
    <header className="conversation-head">
      <div>
        <h2>{conversation.title}</h2>
        <p className="faint" data-conversation-status={conversation.activity.status}>{statusLine(t, conversation.activity.status)}</p>
      </div>
      <div className="conversation-organize">
        <button type="button" className="btn" disabled={c.organizing} aria-pressed={conversation.pinned} onClick={() => { void c.organize({ pinned: !conversation.pinned }); }}>{t(conversation.pinned ? "conversation.unpin" : "conversation.pin")}</button>
        <button type="button" className={`btn${archived ? " pri" : ""}`} disabled={c.organizing} onClick={() => { void c.organize({ state: archived ? "current" : "archived" }); }}>{t(archived ? "conversation.restore" : "conversation.archive")}</button>
      </div>
    </header>
    {!c.readError && conversation.id === id && <LinkedWork sources={c.detail.sources} />}
    {c.organizeFailed && <p className="faint" role="alert">{t("conversation.unorganized")}</p>}
    {readAlert}
    <div className="conversation-stream">
      {shown.length === 0 && c.sent.length === 0 && c.live === null && !c.working && <p className="faint">{t("conversation.empty")}</p>}
      {shown.map((line) => line.kind === "message"
        ? <MessageLine key={line.key} who={line.who} text={line.text} name={line.who === "you" ? you : name} />
        : <div key={line.key} className="conversation-msg failed">
            <span>{t("conversation.failed", { error: line.error })}</span>
            {line.id === retryable && <button type="button" className="btn" disabled={c.sending} onClick={() => { void c.retry(line.id); }}>{t("conversation.retry")}</button>}
          </div>)}
      {c.live !== null && <article className="conversation-msg assistant live" aria-label={t("conversation.answering", { name })}>
        <span className="faint">{t("conversation.answering", { name })}</span>
        <div className="conversation-answer"><Markdown text={c.live} /></div>
      </article>}
      {c.working && <p className="faint conversation-working" role="status">{t("conversation.working", { name })}</p>}
      {c.sent.map(unsentLines)}
    </div>
    {archived && <p className="faint" role="status">{t("conversation.archived")}</p>}
    {canFollow && !c.readError && conversation.id === id && canOffer(conversation) && <FollowTask key={id} client={client} id={id} />}
    {conversation.id === id && question &&
      <ExchangeActions key={JSON.stringify([id, question.key])} client={client} id={id} entryId={question.key} title={conversation.title}
        enabled={conversation.state === "current" && c.currentHistory && !c.sent.length && c.live === null && !c.readError && !c.working && !c.organizing && !c.sending} />}
    <Compose archived={archived} sending={c.sending} onSend={c.send} />
    {c.sendError && <p className="faint" role="alert">{c.sendError.message ?? t("conversation.unsent")}</p>}
  </section>;
}
