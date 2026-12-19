import { Evening } from "./day/evening";
import { ActiveFocus } from "./bar/attention";
import { Activity, useEffect, useMemo, useState } from "react";
import { createClient, type DeskClient } from "@desk/client";
import { Bar, type BarReference } from "./bar/bar";
import { Footer } from "./day/footer";
import { PlanContext, planStatuses } from "./day/day-off";
import { dayOrder } from "./queue/day-off";
import { TimelineView } from "./day/timeline-view";
import { clockAt } from "./day/timeline";
import { AccountMenu } from "./about/about";
import { OutcomeTrend } from "./portfolio/outcome-trend";
import { useDayOpening } from "./portfolio/day-opening";
import { Strategy, useTrialDrafts } from "./portfolio/strategy";
import { Portfolio } from "./settings/portfolio";
import { SettingsScreen } from "./settings/view";
import { useI18n } from "./i18n";
import { QueueView } from "./queue/queue-view";
import { buildQueue, EMPTY_SESSION, isDevelopmentItem, pin, type Entry, type Session } from "./queue/order";
import { useDesk, type DeskState } from "./queue/use-desk";
import { useStartup } from "./queue/use-startup";
import { DayReceipts } from "./conversation/follow";
import { supportsMinor, supportsEvidenceChecks, supportsOutcomeTrend } from "@desk/desk-version";
import type { Startup } from "@desk/startup";
import { WeekView } from "./week/view";
import { DevelopmentPage } from "./development/page";
import { EverythingView } from "./everything/view";
import { Desk } from "./desk/desk";
import { ConversationScreen } from "./conversation/screen";
import { ConversationsView } from "./conversation/list";
import { browserNotifier, interruptionWatcher, type Notifier } from "./queue/notifier";
import { NotifyControl } from "./day/notify-control";
import { AttentionItem } from "./wall/attention-item";
import { WallDetail } from "./wall/detail";
import { readDisplays } from "@desk/displays";
import { safeHref, type SafeHref } from "@desk/safe-link";

const VIEWS = ["day", "week", "everything", "conversations", "development", "portfolio", "strategy"] as const;
type View = typeof VIEWS[number];
type Place = "day" | "everything";

export function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const { t } = useI18n();
  return <div className="seg view-switch" role="group" aria-label={t("view.label")}>
    {VIEWS.map(key => <button type="button" key={key} aria-pressed={view === key} onClick={() => { onChange(key); }}>{t(`view.${key}`)}</button>)}
  </div>;
}

function OpenWall() {
  const { t } = useI18n();
  const [href, setHref] = useState<SafeHref | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const timeout = window.setTimeout(() => {
      request.abort();
      setHref(null);
    }, 10000);
    void readDisplays(request.signal).then(directory => {
      window.clearTimeout(timeout);
      if (!request.signal.aborted) setHref(safeHref(directory?.origin) ?? null);
    });
    return () => {
      request.abort();
      window.clearTimeout(timeout);
    };
  }, [attempt]);
  return href ? <a className="btn quiet open-wall" href={href} target="_blank" rel="noopener noreferrer">{t("wall.open")}</a>
    : <span className="open-wall"><button className="btn quiet" disabled>{t("wall.open")}</button>
      {href === null && <>
        <small role="status">{t("wall.directory.unavailable")}</small>
        <button type="button" className="btn quiet" onClick={() => {
          setHref(undefined);
          retry(n => n + 1);
        }}>{t("wall.directory.retry")}</button>
      </>}</span>;
}

export function Header({ onSettings }: { onSettings: () => void }) {
  const { t } = useI18n();
  return (
    <header>
      <h1>{t("app.title")}</h1>
      <p className="faint tagline">{t("app.tagline")}</p>
      <OpenWall />
      <AccountMenu onSettings={onSettings} />
    </header>
  );
}

interface AppProps { client?: DeskClient; notifier?: Notifier }

export function App(props: AppProps) {
  const { t } = useI18n();
  const params = typeof window === "undefined" ? null : new URLSearchParams(window.location.search);
  if (params?.getAll("view").includes("wall")) {
    return <main className="wrap"><h1>{t("wall.title")}</h1><p role="alert">{t("wall.dedicated")}</p></main>;
  }
  return <DayApp {...props} view={params?.get("view")} />;
}

function DayApp({ client, notifier: givenNotifier, view }: AppProps & { view?: string | null }) {
  const { t } = useI18n();
  const api = useMemo(() => client ?? createClient(), [client]);
  const startup = useStartup(api);
  if (startup.state === "refused") {
    return <main className="wrap"><p className="faint" role="alert">{t("startup.version", { built: startup.built, found: startup.found })}</p></main>;
  }
  if (view === "task" || view === "meeting") {
    if (startup.state !== "ready") return <main className="wrap"><p role="status">{t(startup.state === "failed" ? "wall.connection.failed" : "wall.connection.checking")}</p></main>;
    return <WallDetail client={api} view={view} />;
  }
  if (view === "attention") {
    return <AttentionItem client={api} startup={startup} />;
  }
  return <Workspace initial={view === "strategy" || view === "development" ? view : "day"} api={api} startup={startup} givenNotifier={givenNotifier} />;
}

function briefingReference(queue: Entry[], key: string): BarReference | null {
  const entry = queue.find(candidate => candidate.k === key);
  const card = entry && "item" in entry ? entry.item : undefined;
  return card?.conversationSource ? { source: card.conversationSource, evidence: card.deadlineEvidence ?? [] } : null;
}

interface Attachment {
  key: string;
  source: BarReference["source"];
  ids: Set<string>;
}

function currentReference(queue: Entry[], attached: Attachment | null, verifiedApi: boolean): BarReference | null {
  if (!attached) return null;
  const current = briefingReference(queue, attached.key);
  const { source, ids } = attached;
  if (current?.source.key !== source.key) return { source, evidence: [], blocked: "evidence-missing" };
  const selected = new Set(current.evidence.map(link => link.id));
  if (!verifiedApi || selected.size !== current.evidence.length || ids.size !== selected.size || current.evidence.some(link => !ids.has(link.id))) {
    return { source, evidence: [], blocked: "evidence-unverified" };
  }
  return current;
}

function Workspace({ api, startup, givenNotifier, initial }: { initial: View; api: DeskClient; startup: Startup; givenNotifier?: Notifier }) {
  const { t } = useI18n();
  const notifier = useMemo(() => givenNotifier ?? browserNotifier(), [givenNotifier]);
  const state = useDesk(api, startup);
  const [session, setSession] = useState<Session>(EMPTY_SESSION);
  const [view, setView] = useState<View>(initial);
  const drafts = useTrialDrafts();
  const [outcome, chooseOutcome] = useState<string>();
  const [openEverythingRow, setOpenEverythingRow] = useState<{ id: string; request: number } | null>(null);
  const [openedEverything, setOpenedEverything] = useState(false);
  const [desk, setDesk] = useState<{ slug: string; from: Place } | null>(null);
  const [conversation, setConversation] = useState<string | null>(null);
  const [attached, setAttached] = useState<Attachment | null>(null);
  const [focusDay, setFocusDay] = useState(false);
  const [settings, setSettings] = useState(false);
  const watchInterruptions = useMemo(() => interruptionWatcher(notifier, key => {
    setView("day");
    setDesk(null);
    setConversation(null);
    setSettings(false);
    setSession(current => ({ ...current, pin: `i:${key}`, skip: current.skip.filter(k => k !== `i:${key}`) }));
  }), [notifier]);
  useEffect(() => {
    if (state.view) watchInterruptions(state.view.items.filter(item => !isDevelopmentItem(item)));
  }, [state.view, watchInterruptions]);
  const now = Date.now();
  const queue = state.view ? buildQueue(state.view, state.studio, session, now, state.pick) : [];
  const hidden = desk !== null || conversation !== null || settings;
  const canFollow = startup.state === "ready" && supportsMinor(startup.version ?? "", 25);
  const trendAvailable = startup.state === "ready" && supportsOutcomeTrend(startup.version ?? "");
  const dayOpening = useDayOpening(api.trend, trendAvailable && view === "day", !hidden && state.view !== null);
  const reference = currentReference(queue, attached, startup.state === "ready" && supportsEvidenceChecks(startup.version ?? ""));
  const attach = (key: string) => {
    const selected = briefingReference(queue, key);
    setAttached(selected && { key, source: selected.source, ids: new Set(selected.evidence.map(link => link.id)) });
  };
  const pull = (k: string) => { setSession((current) => (current.pin === k ? current : pin(current, k))); };
  return (
    <main className={`wrap${desk ? " wide" : ""}`}>
      <div className="wrap-body" hidden={hidden}>
        <Header onSettings={() => { setDesk(null); setConversation(null); setSettings(true); }} />
        <Bar desk={state.view} client={api} entries={queue} onPull={pull} onChange={state.refresh} onOpenConversation={id => { setDesk(null); setConversation(id); }}
          reference={reference} onRemoveReference={() => { setAttached(null); }} onAsked={() => { setAttached(null); }}
          onShowCard={key => {
            const target = queue.find(candidate => "item" in candidate && candidate.item.key === key);
            setView("day");
            if (target) pull(target.k);
            setFocusDay(true);
          }} />
        <ViewSwitch view={view} onChange={next => {
          setView(next);
          if (next === "week") state.refreshOutline();
          if (next === "everything") setOpenedEverything(true);
        }} />
        {view === "strategy" && !hidden && (startup.state === "ready" ?
          <Strategy drafts={drafts} selected={outcome} choose={chooseOutcome} items={state.view?.items ?? []} queue={queue}
            openDay={key => { pull(key); setView("day"); }}>
            {trendAvailable && <OutcomeTrend client={api.trend} pendingOpening={dayOpening.pending.current} unconfirmedOpening={dayOpening.unconfirmed} />}
          </Strategy> :
          <p role="status">{t(startup.state === "failed" ? "wall.connection.failed" : "wall.connection.checking")}</p>)}
        {view === "development" && !hidden && (state.view ? <DevelopmentPage view={state.view} client={api} refresh={state.refresh} stale={state.error !== null} /> :
          <p role="status">{t(state.error ? "wall.connection.failed" : "queue.loading")}</p>)}
        {view === "day" && outcome && <button type="button" className="btn trial-back" onClick={() => { setView("strategy"); }}>{t("trial.back")}</button>}
        {view === "day" && <NotifyControl notifier={notifier} />}
        {view === "day" && desk === null && (
          <Activity mode={hidden ? "hidden" : "visible"}>
            <Evening client={api} desk={state.view} enabled={!hidden && !!state.view && !state.error && startup.state === "ready" && supportsMinor(startup.version ?? "", 27)}>
            {canFollow && !hidden && state.view && <DayReceipts client={api} snapshot={state.view.generatedAt} zone={state.view.timeZone} onOpen={setConversation} />}
            <DayView client={api} state={state} session={session} setSession={setSession} now={now} queue={queue} onOpenDesk={slug => { setDesk({ slug, from: "day" }); }} onBriefingOpen={attach} onOpenDevelopment={() => { setView("development"); }} focusRequested={focusDay} onFocused={() => { setFocusDay(false); }} />
            </Evening>
          </Activity>
        )}
        {view === "portfolio" && !hidden && (startup.state === "ready" ? <Portfolio workspace /> :
          <p role="status">{t(startup.state === "failed" ? "wall.connection.failed" : "wall.connection.checking")}</p>)}
        {(view === "week" || (view === "everything" && openEverythingRow)) && (
          <Activity mode={view === "week" ? "visible" : "hidden"}>
            <WeekView state={state} refresh={state.refresh} client={view === "week" && !hidden && startup.state === "ready" && supportsMinor(startup.version ?? "", 29) ? api : undefined} onOpenRow={id => {
              setOpenEverythingRow(current => ({ id, request: (current?.request ?? 0) + 1 }));
              setOpenedEverything(true);
              setView("everything");
            }} />
          </Activity>
        )}
        {openedEverything && <div hidden={view !== "everything"}><EverythingView client={api} openRow={openEverythingRow} active={view === "everything" && desk === null && conversation === null} shares={state.view?.mirror?.balance?.areas} assistantName={state.view?.assistantName} onChange={state.refresh} onOpenDesk={slug => { setDesk({ slug, from: "everything" }); }} /></div>}
        {view === "conversations" && <ConversationsView client={api} assistantName={state.view?.assistantName} active={desk === null && conversation === null} onOpen={id => { setDesk(null); setConversation(id); }} />}
      </div>
      {settings && <SettingsScreen client={api} onChange={state.refresh} onBack={() => { setSettings(false); }} />}
      {conversation !== null && desk === null && <ConversationScreen canFollow={canFollow} client={api} id={conversation} assistantName={state.view?.assistantName} onBack={() => { setConversation(null); }} />}
      {desk && <DeskScreen client={api} slug={desk.slug} from={desk.from} state={state} now={now} onBack={() => { setDesk(null); }} />}
    </main>
  );
}

function DeskScreen({ client, slug, from, state, now, onBack }: { client: DeskClient; slug: string; from: Place; state: DeskState & { refresh: () => void }; now: number; onBack: () => void }) {
  const { t } = useI18n();
  return <Desk client={client} refresh={state.refresh} studio={state.studio} slug={slug} loading={state.view === null && state.error === null} backLabel={t(from === "day" ? "desk.back.day" : "desk.back.everything")} onBack={onBack} now={now} />;
}

export function DayView({ client, state, session, setSession, now, queue: given, onOpenDesk, onBriefingOpen, onOpenDevelopment, focusRequested, onFocused }: {
  client: DeskClient;
  state: DeskState & { refresh: () => void };
  session: Session;
  setSession: (s: Session) => void;
  now: number;
  queue?: readonly Entry[];
  onOpenDesk?: (slug: string) => void;
  onBriefingOpen?: (key: string) => void;
  onOpenDevelopment?: () => void;
  focusRequested?: boolean;
  onFocused?: () => void;
}) {
  const queue = given ?? (state.view ? buildQueue(state.view, state.studio, session, now, state.pick) : []);
  const onPull = (k: string) => { setSession(session.pin === k ? session : pin(session, k)); };
  return (
    <PlanContext.Provider value={planStatuses(state.view ? dayOrder(state.view, session.pin) : undefined)}>
      <ActiveFocus desk={state.view} refresh={state.refresh} />
      <div className="daygrid one">
        <QueueView client={client} state={state} fullQueue={queue} session={session} setSession={setSession} now={now} onOpenDesk={onOpenDesk} onBriefingOpen={onBriefingOpen} focusRequested={focusRequested} onFocused={onFocused} />
        {state.view && <aside className="rail">
          <TimelineView briefed={!state.error} view={state.view} studio={state.studio} clock={clockAt(now)} queue={queue} onPull={onPull} />
          <Footer stale={state.error !== null} view={state.view} client={client} refresh={state.refresh} queue={queue} onPull={onPull} onOpenDevelopment={onOpenDevelopment} />
        </aside>}
      </div>
    </PlanContext.Provider>
  );
}
