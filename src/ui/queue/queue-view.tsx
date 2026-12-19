import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DeskClient } from "@desk/client";
import { useDeskAct } from "../act/use-act";
import { QueueContext, useQueue, type MailReceipt } from "../cards/act";
import { InterruptionFeedback } from "../cards/interruption";
import { RankingMenu } from "../cards/ranking";
import { CardFooterContext } from "../cards/parts";
import { HandoffCard } from "../cards/handoff-card";
import { MailCard, ReceiptLine, RuleOfferCard, SweepCard, UndoLine, WaitingCard } from "../cards/mail-cards";
import { RoundCard, RoundLines, roundTime } from "../cards/round-card";
import { AfterMeetingCard, MeetingSoonCard } from "../cards/meeting-cards";
import { AgentCard, CloseDayCard, DayUndoLine, ItemCard, ProposalCard, TaskCard } from "../cards/queue-cards";
import { mailHealth } from "../day/mail-health";
import { StudioCard } from "../studio/card";
import { useI18n, type I18n } from "../i18n";
import { sweepText } from "../i18n/served";
import { dayOrder } from "./day-off";
import { DayOff } from "../day/day-off";
import { BriefingView } from "../day/briefing-view";
import { around, interruptionReasonMessage, type ThenLine, type WhyNow } from "./around";
import { allowsCardKey, keyMap } from "./keys";
import { buildQueue, canSkip, nextRound, pin, skipFront, type Entry, type Session } from "./order";
import type { DeskState } from "./use-desk";

export function EntryCard({ entry, onDismissMeeting, dismissBusy, onOpenDesk, now = Date.now() }: {
  entry: Entry;
  onDismissMeeting: () => void;
  dismissBusy?: boolean;
  onOpenDesk?: (slug: string) => void;
  now?: number;
}) {
  switch (entry.type) {
    case "soon":
      return <MeetingSoonCard item={entry.item} event={entry.event} />;
    case "after":
      return <AfterMeetingCard item={entry.item} onDismiss={onDismissMeeting} dismissBusy={dismissBusy} />;
    case "agent":
      return <AgentCard item={entry.item} />;
    case "handoff":
      return <HandoffCard item={entry.item} />;
    case "thread":
      return (
        <StudioCard
          thread={entry.thread}
          now={now}
          onDesk={onOpenDesk && (() => onOpenDesk(entry.thread.slug))}
        />
      );
    case "item":
      return entry.item.kind === "mail-waiting" ? <WaitingCard item={entry.item} fresh={entry.fresh} /> : <ItemCard item={entry.item} fresh={entry.fresh} />;
    case "mail":
      return <MailCard item={entry.item} learning={entry.learning} />;
    case "rule":
      return <RuleOfferCard item={entry.item} />;
    case "sweep":
      return <SweepCard sweep={entry.sweep} />;
    case "round":
      return <RoundCard entry={entry} now={now} />;
    case "task":
      return <TaskCard task={entry.task} studio={entry.studio} lead={entry.lead} revision={entry.revision} onOpenDesk={onOpenDesk} />;
    case "proposal":
      return <ProposalCard day={entry.day} />;
    case "close":
      return <CloseDayCard />;
  }
}

export function whyText(why: WhyNow, t: I18n["t"]): string {
  switch (why.kind) {
    case "interrupt": {
      const reasonKey = interruptionReasonMessage(why.reason.code);
      if (!reasonKey) return why.text;
      const label = t(reasonKey, { target: why.reason.target ?? "" });
      return why.text ? `${label} · ${why.text}` : label;
    }
    case "cortex":
      return why.text;
    case "thread":
      return t("queue.why.thread");
    case "task":
      return t("queue.why.task");
  }
}

function WhyNowText({ why }: { why: WhyNow }) {
  const { t } = useI18n();
  return (
    <span>
      <b>{t("queue.why")}</b> {whyText(why, t)}
    </span>
  );
}

function ThenLineView({ then, onPull }: { then: ThenLine; onPull: (k: string) => void }) {
  const i18n = useI18n();
  const { t, tn } = i18n;
  const parts: ReactNode[] = [
    ...then.titles.map(({ k, title }) => <button key={k} type="button" className="lk" onClick={() => onPull(k)}>{title}</button>),
    ...(then.more > 0 ? [<span key="more" className="faint">{tn("queue.then.more", then.more)}</span>] : []),
    ...(then.round ? [then.round] : []).map((r) => (
      <button key={r.k} type="button" className="lk" onClick={() => { onPull(r.k); }}>
        {tn("queue.then.round", r.count)}
      </button>
    )),
    ...then.sweeps.map((s) => (
      <button key={s.k} type="button" className="lk" onClick={() => onPull(s.k)}>
        {tn(s.archive ? "queue.then.sweepArchive" : "queue.then.sweep", s.count, { label: sweepText(s.group, i18n) })}
      </button>
    )),
  ];
  return (
    <div className="nextline">
      <span className="eyebrow">{t("queue.then")}</span>
      {parts.flatMap((part, i) => (i === 0 ? [part] : [<span key={`d${i}`} className="faint">·</span>, part]))}
    </div>
  );
}

export interface QueueBodyProps {
  state: DeskState;
  fullQueue?: readonly Entry[];
  session: Session;
  setSession: (s: Session) => void;
  now: number;
  onOpenDesk?: (slug: string) => void;
  onBriefingOpen?: (key: string) => void;
  focusRequested?: boolean;
  onFocused?: () => void;
}

export function QueueBody({ state, fullQueue, session, setSession, now, onOpenDesk, onBriefingOpen, focusRequested, onFocused }: QueueBodyProps) {
  const i18n = useI18n();
  const { t, tn } = i18n;
  const outer = useQueue();
  const [added, setAdded] = useState<{ text: string; next?: string } | null>(null);
  const [receipt, setReceipt] = useState<{ id: number; receipt: MailReceipt } | null>(null);
  const [answers, setAnswers] = useState<ReadonlyMap<string, "yes" | "no">>(() => new Map());
  const order = state.view && dayOrder(state.view, session.pin);
  const [allDate, setAllDate] = useState<string | null>(null);
  const showAll = order?.date === allDate;
  const queue = state.view ? buildQueue(state.view, state.studio, session, now, state.pick, order ? { order, showAll } : undefined) : [];
  const first = queue.at(0);
  const front = first?.k ?? "";
  const cardStart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusRequested || !state.view) return;
    cardStart.current?.focus();
    onFocused?.();
  }, [focusRequested, state.view, onFocused]);
  const openFromBriefing = (key: string) => {
    if (front !== key) setSession(pin(session, key));
    onBriefingOpen?.(key);
    cardStart.current?.focus();
  };
  useEffect(() => {
    setAdded((a) => (!a ? a : a.next === undefined ? { ...a, next: front } : a.next === front ? a : null));
  }, [front]);
  const dismissal = useDeskAct(outer.refresh);
  const [dismissErrorKey, setDismissErrorKey] = useState<string | null>(null);
  const dismissMeeting = async () => {
    if (first?.type !== "after" || dismissal.isInFlight()) return;
    const { key } = first.item;
    setDismissErrorKey(key);
    await dismissal.act({ action: "meeting.dismiss", key }, () => outer.client.queue.action("meeting.dismiss", key));
  };
  const keys = keyMap(first);
  const escape = () => {
    if (!first || !keys) return;
    if (keys.esc.kind === "dismiss") void dismissMeeting();
    else setSession(skipFront(session, first));
  };
  useEffect(() => {
    if (!first) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !allowsCardKey(event)) return;
      event.preventDefault();
      escape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (!state.view) {
    return <p className="faint">{state.error ? (state.error.message ?? t("error.network")) : t("queue.loading")}</p>;
  }
  const { why, then } = around(queue);
  const waiting = nextRound(state.view);
  const { problems, unknown } = mailHealth(state.view);
  return (
    <QueueContext.Provider value={{ ...outer, myDayDate: state.view.myDay?.date, assistantName: state.view.assistantName, onTask: (title) => setAdded({ text: t("card.task.added", { title }) }), onReceipt: (r) => { setReceipt((last) => ({ id: (last?.id ?? 0) + 1, receipt: r })); } }}>
      <section className="cards" aria-label={t("queue.label")}>
        {state.error ? (
          <p className="faint" role="alert">
            {state.error.message ?? t("error.network")}{" "}
            <button type="button" className="lk" onClick={outer.refresh}>{t("conversation.retry")}</button>
          </p>
        ) : (
          <BriefingView order={order ?? undefined} view={state.view} queue={queue} now={now} onPull={openFromBriefing} />
        )}
        {state.error && unknown && <p className="mail-warning" role="status">{t("queue.sourcesUnknown")}</p>}
        {problems.length > 0 && (
          <p className="mail-warning" role="status">
            {problems.map(({ source, cached }) => t(cached ? "mail.cached" : "mail.unavailable", { source })).join(" ")}{" "}
            {t("mail.check")}
          </p>
        )}
        {!state.error && !state.view.dayOff && state.view.myDay && state.view.myDay.phase !== "closed" &&
          <details className="faint"><summary>{t("dayOff.preview")}</summary>{t("dayOff.absent")}</details>}
        {state.view.dayOff && state.view.dayOff.date !== state.view.myDay?.date && <p role="status" className="mail-warning">{t("dayOff.mismatch")}</p>}
        {order && <DayOff key={order.date} order={order} showAll={showAll} toggle={() => { setAllDate(showAll ? null : order.date); }} queue={fullQueue ?? queue} onPull={openFromBriefing} />}
        {added !== null && (
          <div className="toast row" role="status">
            <span>{added.text}</span>
          </div>
        )}
        {receipt && <ReceiptLine key={receipt.id} receipt={receipt.receipt} onClose={() => { setReceipt(null); }} />}
        <UndoLine done={state.view.autonomy?.done ?? []} now={now} />
        <DayUndoLine day={state.view.myDay} />
        <div className="whyline" ref={cardStart} tabIndex={-1}>
          {why && <WhyNowText why={why} />}
          {waiting && <span>{t("round.next", { time: roundTime(waiting.nextScheduledAt, i18n, now, state.view.timeZone) })}</span>}
          <span>{tn("queue.count", queue.length)}</span>
        </div>
        {waiting && <RoundLines round={waiting} />}
        {first ? (
          <>
            <CardFooterContext.Provider value={"item" in first ? <>
              <InterruptionFeedback
                key={first.k}
                item={first.item}
                answer={answers.get(first.item.key)}
                onAnswer={answer => setAnswers(current => new Map(current).set(first.item.key, answer))}
              />
              <RankingMenu key={`ranking:${first.k}`} item={first.item} onMessage={(text) => { setAdded({ text }); }} />
            </> : null}>
              <EntryCard
                key={first.k}
                entry={first}
                onDismissMeeting={() => void dismissMeeting()}
                dismissBusy={dismissal.busy}
                onOpenDesk={onOpenDesk}
                now={now}
              />
            </CardFooterContext.Provider>
            {first.type === "after" && first.item.key === dismissErrorKey && dismissal.error && (
              <p className="faint" role="alert">{t("meeting.after.dismissError")}</p>
            )}
            {keys && (keys.enter !== null || keys.esc.kind === "dismiss") && <div className="keyhint">
              {keys.enter && <span><kbd>{t("queue.key.enter")}</kbd> {t(keys.enter.label)}</span>}
              {keys.esc.kind === "dismiss" && <span><kbd>{t("queue.key.esc")}</kbd> {t(keys.esc.label)}</span>}
            </div>}
            <div className="row">
              <button type="button" className="btn quiet" aria-keyshortcuts={keys?.esc.kind === "skip" ? "Escape" : undefined} disabled={!canSkip(queue)} onClick={() => setSession(skipFront(session, first))}>
                {keys?.esc.kind === "skip" && <><kbd aria-hidden="true">{t("queue.key.esc")}</kbd>{" "}</>}{t("queue.skip")}
              </button>
              <button type="button" className="btn quiet" onClick={() => setSession(pin(session, first.k))}>
                {session.pin === first.k ? t("queue.unpin") : t("queue.pin")}
              </button>
            </div>
            {then && <ThenLineView then={then} onPull={(k) => setSession(pin(session, k))} />}
          </>
        ) : !unknown && problems.length === 0 && (
          <p className="sub">{t("queue.empty")}</p>
        )}
      </section>
    </QueueContext.Provider>
  );
}

export function QueueView({ client, state, ...body }: QueueBodyProps & { client: DeskClient; state: DeskState & { refresh: () => void } }) {
  return (
    <QueueContext.Provider value={{ client, refresh: state.refresh }}>
      <QueueBody state={state} {...body} />
    </QueueContext.Provider>
  );
}
