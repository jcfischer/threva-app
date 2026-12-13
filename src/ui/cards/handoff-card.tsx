import { useState } from "react";
import type { DeskItem } from "@desk/types";
import { requests, wiredActions, type HandoffAction, type HandoffOp } from "../arrivals/outcomes";
import { useI18n, type TextKey } from "../i18n";
import { actionText } from "../i18n/served";
import { useAct, useAssistantName, useQueue } from "./act";
import { Card, ErrorLine } from "./parts";

const READY_ACTIONS = ["assistant.approve", "assistant.edit", "assistant.discard"] as const;
const FAILED_ACTIONS = ["assistant.retry", "assistant.discard"] as const;

const LABEL: Record<Exclude<HandoffAction, "assistant.retry">, TextKey> = {
  "assistant.approve": "card.handoff.approve",
  "assistant.edit": "card.handoff.edit",
  "assistant.discard": "card.handoff.discard",
};

type Panel = "edit" | "discard" | null;

export function HandoffCard({ item }: { item: DeskItem }) {
  const i18n = useI18n();
  const { t } = i18n;
  const card = useAct();
  const { client } = useQueue();
  const { busy, error } = card;
  const name = useAssistantName();
  const handoff = item.handoff;
  const failed = handoff?.state === "failed";
  const [panel, setPanel] = useState<Panel>(null);
  const [body, setBody] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const offered = wiredActions<HandoffAction>(item, failed ? FAILED_ACTIONS : READY_ACTIONS);

  if ((panel === "edit" && !offered.includes("assistant.edit")) || (panel === "discard" && !offered.includes("assistant.discard"))) {
    setPanel(null);
  }

  const send = async (request: Record<string, unknown>) => {
    setDone(null);
    const result = await card.act<{ message?: string }>({ mail: request }, () => client.mail.send<{ message?: string }>(request));
    if (!result.ok) return;
    setPanel(null);
    if (result.data.message) setDone(result.data.message);
  };
  const decide = (op: HandoffOp) => send(requests.handoff(item.key, op));
  const label = (action: HandoffAction): string => {
    if (action !== "assistant.retry") return t(LABEL[action]);
    const served = [...item.actions, ...(item.more ?? [])].find((a) => a.id === action);
    return served && (served.labelPhrase !== undefined || served.content !== undefined) ? actionText(served, i18n) : t("phrase.assistantRetry", { name });
  };
  const choose = (action: HandoffAction) => {
    setDone(null);
    if (action === "assistant.edit") {
      setBody(handoff?.draft ?? "");
      setPanel("edit");
    } else if (action === "assistant.discard") {
      setPanel("discard");
    } else {
      setPanel(null);
      void decide(action);
    }
  };

  return (
    <Card eyebrow={t("card.handoff.eyebrow", { name })} itemKey={item.key}>
      <span className="q">{item.title}</span>
      {failed && <span className="sub">{item.why}</span>}
      {!failed && !!handoff?.findings?.length && (
        <ul className="plain" aria-label={t("card.handoff.findings", { name })}>
          {handoff.findings.map((finding, i) => (
            <li key={i}>{finding}</li>
          ))}
        </ul>
      )}
      {!failed && handoff?.draft !== undefined && (
        <div className="ivy" role="group" aria-label={t("card.handoff.draft")}>
          <span className="from">{t("card.handoff.draft")}</span>
          <p className="handoff-draft">{handoff.draft}</p>
        </div>
      )}
      <div className="row">
        {offered.map((action, i) => (
          <button key={action} type="button" className={i === 0 ? "btn pri" : "btn"} aria-pressed={action === "assistant.edit" ? panel === "edit" : undefined} disabled={busy} onClick={() => { choose(action); }}>
            {label(action)}
          </button>
        ))}
      </div>
      {panel === "edit" && (
        <>
          <textarea aria-label={t("card.mail.reply")} value={body} rows={8} disabled={busy} onInput={(e) => { setBody(e.currentTarget.value); }} />
          <span className="faint">{t("card.mail.notSent")}</span>
          <div className="row">
            <button type="button" className="btn pri" disabled={busy || !body.trim()} onClick={() => void send(requests.draft(item.key, body))}>
              {t("card.handoff.saveDraft")}
            </button>
            <button type="button" className="btn quiet" disabled={busy} onClick={() => { setPanel(null); }}>
              {t("card.mail.cancel")}
            </button>
          </div>
        </>
      )}
      {panel === "discard" && (
        <div className="row">
          <button type="button" className="btn pri" disabled={busy} onClick={() => void decide("assistant.discard")}>
            {t("card.handoff.confirmDiscard")}
          </button>
          <button type="button" className="btn quiet" disabled={busy} onClick={() => { setPanel(null); }}>
            {t("card.mail.cancel")}
          </button>
        </div>
      )}
      {done && <span className="faint">{done}</span>}
      <ErrorLine error={error} />
    </Card>
  );
}
