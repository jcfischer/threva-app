import { safeHref } from "@desk/safe-link";
import { memo, useState } from "react";
import type { DeskDay, DeskItem, TodayTask } from "@desk/types";
import { useI18n, type TextKey } from "../i18n";
import { SourceLink, SourceMark } from "../source-mark";
import { actionText, gapText, linkText, pickText } from "../i18n/served";
import type { TaskLead } from "../queue/order";
import { startDay, taskDone } from "../queue/keys";
import { putNoteAway } from "../act/use-act";
import { useAct, useQueue } from "./act";
import { Card, ErrorLine, MakeTaskButton, Mentioned } from "./parts";

const RANGER_ACTION_LABEL: Partial<Record<string, TextKey>> = {
  "ranger.retry": "card.agent.action.ranger.retry",
  "ranger.approve": "card.agent.action.ranger.approve",
};

const AgentReport = memo(function AgentReport({ detail, question, body }: Pick<DeskItem, "detail" | "question"> & { body: string }) {
  const { t } = useI18n();
  const report = [...new Set([detail.summary, question?.condition, question?.reason, ...detail.history ?? []])]
    .filter(line => line && line !== body);
  if (!report.length) return null;
  return (
    <details className="agent-report">
      <summary>{t("card.agent.details")}</summary>
      <ul>{report.map(line => <li key={line}>{line}</li>)}</ul>
    </details>
  );
});

export function AgentCard({ item }: { item: DeskItem }) {
  const i18n = useI18n();
  const { t } = i18n;
  const card = useAct();
  const { client } = useQueue();
  const { busy, error, act } = card;
  const plan = card.offersTask(item);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const wired = item.actions.filter((a) => a.wired);
  const rules = wired.some((a) => a.id === "ranger.rule");
  const choices = rules ? (item.explanation?.choices ?? []) : [];
  const links = item.detail.links.flatMap((l) => { const url = safeHref(l.url); return url ? [{ label: linkText(l, i18n), url }] : []; });
  const opens = wired.flatMap((a) => { const url = a.id === "open" ? safeHref(a.url) : undefined; return url && !links.some((l) => l.url === url) ? [{ id: a.id, url }] : []; });
  const sends = wired.flatMap((a) => { const label = RANGER_ACTION_LABEL[a.id]; return label && !a.url ? [{ ...a, label }] : []; });
  const [own, ...related] = item.detail.refs ?? [];
  const refs = [...new Set(related)].filter((r) => r && r !== own);
  const blocked = item.kind === "agent-blocked" || item.kind === "agent-failed";
  const escalation = item.kind === "escalation";
  const guidance = blocked && item.suggestion ? item.whyContent?.reason : undefined;
  const failure = item.kind === "agent-failed" && !item.suggestion && item.detail.summary ? item.detail.summary : undefined;
  const body = guidance ?? failure ?? item.explanation?.sentence ?? item.question?.reason ?? item.why;
  const effects = [
    rules && !sent && t(escalation ? "card.agent.effect.record" : "card.agent.effect.resume"),
    ...sends.map(a => t(a.id === "ranger.retry" ? "card.agent.effect.retry" : "card.agent.effect.approve")),
    blocked && !rules && !sends.length && t("card.agent.effect.unavailable"),
    plan && t("card.agent.effect.task"),
    (links.length > 0 || opens.length > 0) && t("card.agent.effect.link"),
  ].filter(Boolean);
  const send = async () => {
    const ruling = text.trim();
    const result = await act({ ruling: item.key, text: ruling }, (requestId) => client.queue.ruling(item.key, ruling, requestId));
    if (result.ok) setSent(true);
  };
  return (
    <Card eyebrow={t("card.agent.eyebrow")} pill={<span className="pill wait">{t("card.agent.waits")}</span>}>
      <span className="q"><Mentioned text={item.title} mentions={item.mentions} /></span>
      <span className="sub"><Mentioned text={body} mentions={item.mentions} /></span>
      {blocked && item.suggestion && <span className="sub">{item.suggestion}</span>}
      <AgentReport detail={item.detail} question={item.question} body={body} />
      {choices.length > 0 && !sent && (
        <div role="group" aria-label={t("card.agent.choices")}>
          {choices.map((c) => (
            <button key={c.label} type="button" className="chip" aria-pressed={text === c.ruling} onClick={() => setText(c.ruling)}>
              <b>{c.label}</b>
              <span className="faint">{c.consequence}</span>
            </button>
          ))}
        </div>
      )}
      {rules && (sent ? (
        <span className="faint">{t(escalation ? "card.agent.recorded" : "card.agent.sent")}</span>
      ) : (
        <textarea aria-label={t(escalation ? "card.agent.answer" : "card.agent.ruling")} placeholder={t(escalation ? "card.agent.answer" : "card.agent.ruling")} value={text} onChange={(e) => setText(e.target.value)} rows={3} />
      ))}
      {effects.length > 0 && <span className="faint">{effects.join(" ")}</span>}
      {(rules && !sent) || plan || sends.length > 0 || opens.length > 0 || links.length > 0 ? (
        <div className="row">
          {rules && !sent && (
            <button type="button" className="btn pri" disabled={busy || !text.trim()} onClick={send}>
              {t(escalation ? "card.agent.record" : "card.agent.action.ranger.rule")}
            </button>
          )}
          {sends.map((a) => (
            <button key={a.id} type="button" className={a.role === "primary" ? "btn pri" : "btn"} disabled={busy} onClick={() => act({ action: a.id, key: item.key }, () => client.queue.action(a.id, item.key))}>
              {t(a.label)}
            </button>
          ))}
          <MakeTaskButton item={item} act={card} />
          {opens.map((a) => (
            <a key={a.url} className="btn quiet" href={a.url} target="_blank" rel="noreferrer">
              {t("card.agent.action.open")}
            </a>
          ))}
          {links.map((l) => (
            <a key={l.url} className="btn quiet" href={l.url} target="_blank" rel="noreferrer">
              {l.label}
            </a>
          ))}
        </div>
      ) : null}
      {refs.length > 0 && <span className="faint">{t("card.agent.refs")} {refs.join(", ")}</span>}
      <ErrorLine error={error} />
    </Card>
  );
}

const NOTE_ID = /^[1-9]\d*$/;

function reminderNote(item: DeskItem): number | null {
  if (item.kind !== "reminder") return null;
  const target = item.actions.find((a) => a.id === "reminder.done")?.target;
  return target !== undefined && NOTE_ID.test(target) && Number.isSafeInteger(Number(target)) ? Number(target) : null;
}

export function ItemCard({ item, fresh }: { item: DeskItem; fresh: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const card = useAct();
  const { client, refresh } = useQueue();
  const plan = card.offersTask(item);
  const note = reminderNote(item);
  const links = item.actions.flatMap((a) => { const url = safeHref(a.url); return url ? [{ ...a, url }] : []; });
  return (
    <Card eyebrow={item.source || t("card.item.eyebrow")} pill={fresh ? <span className="pill think">{t("card.item.new")}</span> : undefined}>
      <span className="q">{item.title}</span>
      <span className="sub">{item.why}</span>
      {(note !== null || plan || links.length > 0) && (
        <div className="row">
          {note !== null && (
            <button type="button" className="btn pri" disabled={card.busy} onClick={() => void putNoteAway(card.act, client, refresh, note)}>
              {t("card.reminder.done")}
            </button>
          )}
          <MakeTaskButton item={item} act={card} />
          {links.map((a) => (
            <a key={a.id} className="btn quiet" href={a.url} target="_blank" rel="noreferrer">
              {actionText(a, i18n)}
            </a>
          ))}
        </div>
      )}
      <ErrorLine error={card.error} />
    </Card>
  );
}

function LeadLine({ lead }: { lead: TaskLead }) {
  const i18n = useI18n();
  if (lead.kind === "unavailable") return <span className="sub" role="status">{lead.reason}</span>;
  const gap = gapText(lead.gap, i18n);
  const why = lead.kind === "chosen" ? i18n.t("day.yourChoice") : pickText(lead.reason, i18n);
  return (
    <span className="sub lead">
      {gap !== null && <b>{gap}</b>}
      {gap !== null && " · "}
      {why}
    </span>
  );
}

export function TaskCard({ task, studio, lead = null, revision = null, onOpenDesk }: { task: TodayTask; studio: string | null; lead?: TaskLead | null; revision?: number | null; onOpenDesk?: (slug: string) => void }) {
  const { t } = useI18n();
  const { refresh } = useQueue();
  const { busy, error, perform, changeMyDay } = useAct(studio === null ? taskDone(task) : undefined);
  const select = async (id: string | null) => {
    if (revision === null) return;
    const result = await changeMyDay({ op: "select", revision, id });
    if (!result.ok && result.status === 409) refresh();
  };
  const ahead = lead?.kind === "suggested" || lead?.kind === "chosen";
  return (
    <Card eyebrow={task.areaTitle || t("card.task.eyebrow")}>
      <span className="q">{task.task.title}<SourceMark external={task.task.external} /></span>
      {lead && <LeadLine lead={lead} />}
      <div className="row">
        {studio === null ? (
          <button type="button" className="btn pri" disabled={busy} onClick={perform}>
            {t("card.task.done")}
          </button>
        ) : onOpenDesk && (
          <button type="button" className="btn pri" onClick={() => { onOpenDesk(studio); }}>
            {t("desk.open")}
          </button>
        )}
        {revision !== null && !ahead && (
          <button type="button" className="btn" disabled={busy} onClick={() => void select(task.task.id)}>
            {t("day.workNow")}
          </button>
        )}
        {revision !== null && (lead?.kind === "chosen" || lead?.kind === "unavailable") && (
          <button type="button" className="btn" disabled={busy} onClick={() => void select(null)}>
            {t("day.useSuggestion")}
          </button>
        )}
        <button type="button" className="btn" disabled={busy} onClick={() => void changeMyDay({ op: "defer", id: task.task.id })}>
          {t("card.day.notToday")}
        </button>
        <SourceLink external={task.task.external} className="btn quiet" />
      </div>
      <ErrorLine error={error} />
    </Card>
  );
}

export const MIN_DAY_CAP = 1;
export const MAX_DAY_CAP = 7;

export function ProposalCard({ day }: { day: DeskDay }) {
  const { t, tn } = useI18n();
  const { busy, error, perform, changeMyDay } = useAct(startDay(day));
  const [swapping, setSwapping] = useState<string | null>(null);
  const ids = day.items.map((item) => item.task.id);
  const swap = async (id: string, alternate: string) => {
    const result = await changeMyDay({ op: "draft", ids: ids.map((each) => (each === id ? alternate : each)) });
    if (result.ok) setSwapping(null);
  };
  return (
    <Card eyebrow={t("card.task.eyebrow")}>
      <span className="q">{t("card.day.proposal")}</span>
      <ol className="day-proposal">
        {day.items.map((item) => (
          <li key={item.task.id}>
            <div className="row">
              <span>
                {item.task.title}<SourceMark external={item.task.external} />
                {item.areaTitle && <span className="faint"> · {item.areaTitle}</span>}
              </span>
              <span className="row">
                <button type="button" className="btn quiet" disabled={busy} aria-expanded={swapping === item.task.id} onClick={() => { setSwapping(swapping === item.task.id ? null : item.task.id); }}>
                  {t("card.day.swap")}
                </button>
                <button type="button" className="btn quiet" disabled={busy} onClick={() => void changeMyDay({ op: "defer", id: item.task.id })}>
                  {t("card.day.notToday")}
                </button>
              </span>
            </div>
            {swapping === item.task.id && (
              <div className="day-alternates" role="group" aria-label={t("card.day.swapFor", { title: item.task.title })}>
                {day.alternates.length === 0 ? (
                  <span className="faint">{t("card.day.noAlternates")}</span>
                ) : day.alternates.map((alternate) => (
                  <button key={alternate.task.id} type="button" className="btn" disabled={busy} onClick={() => void swap(item.task.id, alternate.task.id)}>
                    {alternate.task.title}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
      <div className="row">
        <span>{tn("card.day.cap", day.cap)}</span>
        <button type="button" className="btn quiet" aria-label={t("card.day.capLess")} disabled={busy || day.cap <= MIN_DAY_CAP} onClick={() => void changeMyDay({ op: "cap", cap: day.cap - 1 })}>
          −
        </button>
        <button type="button" className="btn quiet" aria-label={t("card.day.capMore")} disabled={busy || day.cap >= MAX_DAY_CAP} onClick={() => void changeMyDay({ op: "cap", cap: day.cap + 1 })}>
          +
        </button>
      </div>
      {day.capsOverridden && (
        <div className="row">
          <span className="faint">{t("card.day.usualCap", { cap: day.configuredCaps.cap })}</span>
          <button type="button" className="btn quiet" disabled={busy} onClick={() => void changeMyDay({ op: "reset-caps" })}>
            {t("card.day.useUsualCap")}
          </button>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn pri" disabled={busy} onClick={() => { void perform(); }}>
          {t("card.day.start")}
        </button>
        <button type="button" className="btn" disabled={busy || ids.length === 0} onClick={() => void changeMyDay({ op: "draft", ids: ids.slice(0, 1) })}>
          {t("card.day.justOne")}
        </button>
        <button type="button" className="btn quiet" disabled={busy} onClick={() => void changeMyDay({ op: "propose" })}>
          {t("card.day.fresh")}
        </button>
      </div>
      <ErrorLine error={error} />
    </Card>
  );
}

export function CloseDayCard() {
  const { t } = useI18n();
  const { busy, error, changeMyDay } = useAct();
  return (
    <Card eyebrow={t("card.task.eyebrow")}>
      <span className="q">{t("card.day.closeHeading")}</span>
      <div className="row">
        <button type="button" className="btn" disabled={busy} onClick={() => void changeMyDay({ op: "close" })}>
          {t("card.day.close")}
        </button>
      </div>
      <ErrorLine error={error} />
    </Card>
  );
}

export function DayUndoLine({ day }: { day: DeskDay | undefined }) {
  const { t } = useI18n();
  const { busy, error, changeMyDay } = useAct();
  const lines = [
    ...(day?.undos ?? []).map((u) => ({ receipt: u.receipt, text: t("card.day.setAside", { title: u.title }) })),
    ...(day?.dayUndo ? [{ receipt: day.dayUndo.receipt, text: day.dayUndo.text }] : []),
  ];
  if (lines.length === 0) return null;
  return (
    <>
      {lines.map((line) => (
        <div key={line.receipt} className="toast row">
          <span>{line.text}</span>
          <button type="button" className="lk" disabled={busy} onClick={() => void changeMyDay({ op: "undo", receipt: line.receipt })}>
            {t("undo")}
          </button>
        </div>
      ))}
      <ErrorLine error={error} />
    </>
  );
}
