import { WaitingCards } from "./waiting";
import { QueueContext } from "../cards/act";
import { useState } from "react";
import type { DeskClient } from "@desk/client";
import type { DeskCorrection, DeskView } from "@desk/types";
import { putNoteAway, useDeskAct } from "../act/use-act";
import { ErrorLine } from "../cards/parts";
import { RANKING_KEYS } from "../cards/ranking";
import { useI18n } from "../i18n";
import { inboxCard } from "../queue/around";
import { isMailItem, type Entry } from "../queue/order";
import { mailHealth } from "./mail-health";
import { formatLength } from "./timeline-view";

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

function DelegatedLine({ agents, now, defaultOpen, queue, sources, stale }: { queue: readonly Entry[]; sources: DeskView["sources"]; stale: boolean; agents: NonNullable<DeskView["agents"]>; now: number; defaultOpen: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(defaultOpen);
  const list = agents.working.length > 0;
  return (
    <div className="slot" style={LINE}>
      <WaitingCards agents={agents} queue={queue} sources={sources} stale={stale} defaultOpen={defaultOpen} />
      {list && (
        <button type="button" className="btn quiet" aria-expanded={open} onClick={() => setOpen(!open)} style={{ justifySelf: "start", paddingLeft: 0 }}>
          {open ? t("footer.delegated.hide") : t("footer.delegated.show")}
        </button>
      )}
      {list && open && (
        <ul className="plain">
          {agents.working.map((w) => (
            <li key={`${w.title}:${w.since}`}>
              <b>{w.title}</b> <span className="faint">{[w.note, t("footer.delegated.since", { length: formatLength(i18n, now - w.since) })].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      )}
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
  const { t } = useI18n();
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
      {corrections.length > 0 && <b>{t("ranking.title")}</b>}
      {corrections.length > 0 && (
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
      )}
      {message && <span className="faint" role="status">{message}</span>}
      <ErrorLine error={error} />
    </div>
  );
}

export function Footer({ view, client, refresh, now, defaultOpen = false, queue = [], onPull, stale = false }: { stale?: boolean; view: DeskView; client: DeskClient; refresh: () => void; now?: number; defaultOpen?: boolean; queue?: readonly Entry[]; onPull?: (k: string) => void }) {
  return (
    <section className="rail">
      <InboxLine view={view} queue={queue} onPull={onPull} />
      {view.routines && <RoutinesLine routines={view.routines} />}
      {view.agents && <QueueContext.Provider value={{ client, refresh, myDayDate: view.myDay?.date, assistantName: view.assistantName }}>
        <DelegatedLine agents={view.agents} now={now ?? Date.now()} defaultOpen={defaultOpen} queue={queue} sources={view.sources} stale={stale} />
      </QueueContext.Provider>}
      <KeepInMind notes={view.notes ?? []} client={client} refresh={refresh} />
      <RankingSection corrections={view.corrections ?? []} client={client} refresh={refresh} />
    </section>
  );
}
