import { useState } from "react";
import type { DeskClient } from "@desk/client";
import type { DeskCorrection, DeskView } from "@desk/types";
import { putNoteAway, useDeskAct } from "../act/use-act";
import { ErrorLine } from "../cards/parts";
import { RANKING_KEYS } from "../cards/ranking";
import { useI18n } from "../i18n";
import { inboxCard } from "../queue/around";
import { developmentItems, isMailItem, type Entry } from "../queue/order";
import { developmentCountsDiffer } from "../development/page";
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

function DevelopmentLine({ count, partial, onOpen }: { count: number; partial: boolean; onOpen?: () => void }) {
  const { t, tn } = useI18n();
  if (count === 0 && !partial) return null;
  const label = <><b>{t("footer.development")}</b> <span className="faint">· {tn("footer.development.count", count)}</span>{partial && <span role="status"> {t("development.partial")}</span>}</>;
  return onOpen
    ? <button type="button" className="slot" style={LINE} onClick={onOpen}><span>{label}</span></button>
    : <div className="slot" style={LINE}><span>{label}</span></div>;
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

export function Footer({ view, client, refresh, queue = [], onPull, onOpenDevelopment, stale = false }: { stale?: boolean; view: DeskView; client: DeskClient; refresh: () => void; queue?: readonly Entry[]; onPull?: (k: string) => void; onOpenDevelopment?: () => void }) {
  const development = developmentItems(view);
  return (
    <section className="rail">
      <InboxLine view={view} queue={queue} onPull={onPull} />
      {view.routines && <RoutinesLine routines={view.routines} />}
      {view.agents && <DelegatedLine agents={view.agents} stale={stale} />}
      <DevelopmentLine count={development.length} partial={developmentCountsDiffer(view, development)} onOpen={onOpenDevelopment} />
      <Delegated client={client} items={stale ? null : view.items} />
      <KeepInMind notes={view.notes ?? []} client={client} refresh={refresh} />
      <RankingSection corrections={view.corrections ?? []} client={client} refresh={refresh} />
    </section>
  );
}
