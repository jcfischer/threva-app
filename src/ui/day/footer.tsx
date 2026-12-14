import { QueueContext } from "../cards/act";
import { useState } from "react";
import type { DeskClient } from "@desk/client";
import type { DeskCorrection, DeskItem, DeskView } from "@desk/types";
import { putNoteAway, useDeskAct } from "../act/use-act";
import { ErrorLine } from "../cards/parts";
import { RANKING_KEYS } from "../cards/ranking";
import { useI18n } from "../i18n";
import { inboxCard } from "../queue/around";
import { AgentCard } from "../cards/queue-cards";
import { developmentItems, isMailItem, type Entry } from "../queue/order";
import { mailHealth } from "./mail-health";
import { Delegated } from "./delegated";

const LINE = { gridTemplateColumns: "minmax(0,1fr)" } as const;

function InboxLine({ view, queue, onPull }: { view: DeskView; queue: readonly Entry[]; onPull?: (k: string) => void }) {
  const { t, tn } = useI18n();
  const mails = view.items.filter(isMailItem).length;
  const groups = (view.mailSweeps?.length ?? 0) + (view.mailDigests?.length ?? 0);
  const { problems, unknown } = mailHealth(view);
  const counts = mails || groups ? `${tn("footer.inbox.mails", mails)} · ${tn("footer.inbox.groups", groups)}` : null;
  const status = problems.length ? t("footer.inbox.incomplete") : unknown ? t("footer.inbox.unknown") : null;
  const card = inboxCard(queue);
  const pull = card && onPull ? () => onPull(card.k) : undefined;
  const Line = pull ? "button" : "div";
  return (
    <Line type={pull ? "button" : undefined} onClick={pull} className="slot" style={LINE}>
      <span>
        <b>{t("footer.inbox")}</b>{" "}
        <span className="faint">{[status, counts].filter(Boolean).join(" · ") || t("footer.inbox.clear")}</span>
      </span>
    </Line>
  );
}

function RoutinesLine({ routines }: { routines: NonNullable<DeskView["routines"]> }) {
  const { t, tn } = useI18n();
  return (
    <div className="slot" style={LINE}>
      <span>
        <b>{t("footer.routines")}</b>{" "}
        <span className="faint">
          {tn("footer.routines.installed", routines.installed.length)} · {tn("footer.routines.pending", routines.pending.length)}
        </span>
      </span>
    </div>
  );
}

function DelegatedLine({ agents, stale }: { stale: boolean; agents: NonNullable<DeskView["agents"]> }) {
  const { t } = useI18n();
  return (
    <div className="slot" style={LINE}>
      <span><b>{t("footer.delegated")}</b> <span className="faint">{agents.line}</span></span>
      {stale && <span role="status">{t("delegated.stale")}</span>}
    </div>
  );
}

function DevelopmentRow({ item, failed }: { item: DeskItem; failed: boolean }) {
  const { t } = useI18n();
  const notice = failed || (item.freshness && item.freshness !== "fresh" && item.freshness !== "stale")
    ? t("delegated.unavailable") : item.freshness === "stale" ? t("delegated.stale") : null;
  return notice ? <span role="status">{item.title} · {notice}</span> : <AgentCard key={JSON.stringify([item.kind, item.source, item.sourceRevision, item.since])} item={item} />;
}

const WAITING_KINDS: readonly DeskItem["kind"][] = ["agent-blocked", "agent-failed", "escalation"];

function DevelopmentLane({ items, sources, stale, staleNotice, waiting, defaultOpen }: { items: readonly DeskItem[]; sources: DeskView["sources"]; stale: boolean; staleNotice: boolean; waiting: number | undefined; defaultOpen: boolean }) {
  const { t, tn } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const partial = waiting !== undefined && items.filter(item => WAITING_KINDS.includes(item.kind)).length !== waiting
    && <span role="status">{t("footer.development.partial")}</span>;
  if (items.length === 0) return partial ? <div className="slot" style={LINE}>{partial}</div> : null;
  const failed = new Set(sources?.filter(source => !source.ok).map(source => source.id));
  return (
    <div className="slot" style={LINE}>
      <button type="button" className="development-toggle" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        <b>{t("footer.development")}</b> <span className="faint">{tn("footer.development.count", items.length)}</span>{" "}
        <span>{open ? t("footer.development.hide") : t("footer.development.show")}</span>
      </button>
      {partial}
      {open && staleNotice && <span role="status">{t("delegated.stale")}</span>}
      {open && !stale && <ul className="plain development-list" aria-label={t("footer.development")}>
        {items.map(item => <li key={item.key}><DevelopmentRow item={item} failed={failed.has(item.source)} /></li>)}
      </ul>}
    </div>
  );
}

type Note = NonNullable<DeskView["notes"]>[number];

function KeepInMind({ notes, client, refresh }: { notes: readonly Note[]; client: DeskClient; refresh: () => void }) {
  const { t } = useI18n();
  const { busy, error, act } = useDeskAct(refresh);
  if (notes.length === 0 && !error) return null;
  return (
    <div className="slot" style={LINE}>
      {notes.length > 0 && <b>{t("footer.keep")}</b>}
      {notes.length > 0 && (
        <ul className="plain">
          {notes.map((note) => (
            <li key={note.id} className="row">
              <span>{note.text}</span>
              <button type="button" className="btn quiet" aria-label={t("footer.keep.putAwayLabel", { text: note.text })} disabled={busy} onClick={() => void putNoteAway(act, client, refresh, note.id)}>
                {t("footer.keep.putAway")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

function RankingSection({ corrections, client, refresh }: { corrections: readonly DeskCorrection[]; client: DeskClient; refresh: () => void }) {
  const { t, tn } = useI18n();
  const { busy, error, act, isInFlight } = useDeskAct(refresh);
  const [message, setMessage] = useState<string | null>(null);
  if (corrections.length === 0 && !error && !message) return null;
  const undo = async (c: DeskCorrection) => {
    if (isInFlight()) return;
    setMessage(null);
    const result = await act({ ranking: { kind: c.kind, source: c.source, mode: null } }, () => client.ranking.undo(c.kind, c.source));
    if (result.ok) setMessage(result.data.message ?? null);
  };
  return (
    <div className="slot" style={LINE}>
      {corrections.length > 0 && <details className="ranking-changes">
        <summary>{tn("ranking.summary", corrections.length)}</summary>
        <ul className="plain">
          {corrections.map((c) => (
            <li key={`${c.kind}:${c.source}`} className="row">
              <span>{t(RANKING_KEYS[c.mode].line, { label: c.label })}</span>
              <button type="button" className="btn quiet" aria-label={t("ranking.undoLabel", { mode: t(RANKING_KEYS[c.mode].label), label: c.label })} disabled={busy} onClick={() => void undo(c)}>
                {t("ranking.undo")}
              </button>
            </li>
          ))}
        </ul>
      </details>}
      {message && <span className="faint" role="status">{message}</span>}
      <ErrorLine error={error} />
    </div>
  );
}

export function Footer({ view, client, refresh, defaultOpen = false, queue = [], onPull, stale = false }: { stale?: boolean; view: DeskView; client: DeskClient; refresh: () => void; defaultOpen?: boolean; queue?: readonly Entry[]; onPull?: (k: string) => void }) {
  const development = developmentItems(view);
  return (
    <section className="rail">
      <InboxLine view={view} queue={queue} onPull={onPull} />
      {view.routines && <RoutinesLine routines={view.routines} />}
      {view.agents && <DelegatedLine agents={view.agents} stale={stale} />}
      <QueueContext.Provider value={{ client, refresh, myDayDate: view.myDay?.date, assistantName: view.assistantName }}>
        <DevelopmentLane items={development} sources={view.sources} stale={stale} staleNotice={stale && !view.agents} waiting={view.agents?.waiting} defaultOpen={defaultOpen} />
      </QueueContext.Provider>
      <Delegated client={client} items={stale ? null : view.items} />
      <KeepInMind notes={view.notes ?? []} client={client} refresh={refresh} />
      <RankingSection corrections={view.corrections ?? []} client={client} refresh={refresh} />
    </section>
  );
}
