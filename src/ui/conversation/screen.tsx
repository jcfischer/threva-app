import { useState } from "react";
import type { DeskClient } from "@desk/client";
import type { ConversationEntry, ConversationMeta } from "@desk/types";
import { useI18n, type I18n } from "../i18n";
import { Markdown } from "../markdown";
import { saidCount, timeout, useConversation, type Schedule, type Sent } from "./use-conversation";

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

export function ConversationScreen({ client, id, assistantName, onBack, schedule = timeout }: {
  client: DeskClient;
  id: string;
  assistantName?: string | null;
  onBack: () => void;
  schedule?: Schedule;
}) {
  const { t } = useI18n();
  const c = useConversation(client, id, schedule);
  const [text, setText] = useState("");
  const back = <div className="desk-bar"><button type="button" className="btn quiet" onClick={onBack}>{t("conversation.back")}</button></div>;
  if (!c.detail) {
    return <section className="conversation" aria-label={t("conversation.label")}>
      {back}
      {c.readError
        ? <p className="faint" role="alert">{c.readError.message ?? t("conversation.unreadable")}</p>
        : <p className="faint" role="status">{t("conversation.opening")}</p>}
    </section>;
  }
  const { conversation } = c.detail;
  const archived = conversation.state === "archived";
  const name = assistantName ?? t("conversation.assistant");
  const shown = lines(c.entries);
  const lastFailure = shown.findLast((line) => line.kind === "failure");
  const submit = async () => {
    if (archived || c.sending) return;
    const typed = text.trim();
    if (await c.send(typed)) setText((current) => (current.trim() === typed ? "" : current));
  };
  const unsentLines = (item: Sent) => <div key={`sent:${item.inputId}`} className="conversation-sent">
    {saidCount(c.entries, item.text) <= item.before && <article className="conversation-msg you"><span className="faint">{t("conversation.you")}</span><p>{item.text}</p></article>}
    {(item.status === "queued" || item.status === "placed") && <p className="faint conversation-pending" role="status">{t(item.status === "queued" ? "conversation.pending.queued" : "conversation.pending.placed")}</p>}
  </div>;
  return <section className="conversation" aria-label={t("conversation.label")}>
    {back}
    <header className="conversation-head">
      <h2>{conversation.title}</h2>
      <p className="faint" data-conversation-status={conversation.activity.status}>{statusLine(t, conversation.activity.status)}</p>
    </header>
    <div className="conversation-stream">
      {shown.length === 0 && c.sent.length === 0 && <p className="faint">{t("conversation.empty")}</p>}
      {shown.map((line) => line.kind === "message"
        ? <article key={line.key} className={`conversation-msg ${line.who}`}>
            <span className="faint">{line.who === "you" ? t("conversation.you") : name}</span>
            {line.who === "assistant" ? <div className="conversation-answer"><Markdown text={line.text} /></div> : <p>{line.text}</p>}
          </article>
        : <div key={line.key} className="conversation-msg failed">
            <span>{t("conversation.failed", { error: line.error })}</span>
            {line === lastFailure && !archived && <button type="button" className="btn" disabled={c.sending} onClick={() => { void c.retry(line.id); }}>{t("conversation.retry")}</button>}
          </div>)}
      {c.sent.map(unsentLines)}
    </div>
    {archived && <p className="faint" role="status">{t("conversation.archived")}</p>}
    <div className="conversation-compose">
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
      <button type="button" className="btn pri" disabled={archived || c.sending || !text.trim()} onClick={() => { void submit(); }}>{t("conversation.send")}</button>
    </div>
    {c.sendError && <p className="faint" role="alert">{c.sendError.message ?? t("conversation.unsent")}</p>}
  </section>;
}
