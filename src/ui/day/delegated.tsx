import { useEffect, useState } from "react";
import type { DeskClient } from "@desk/client";
import { evidenceTarget, sessionTarget } from "@desk/live-work";
import { safeHref } from "@desk/safe-link";
import type { DeskItem, LiveWorkRun, LiveWorkSnapshot } from "@desk/types";
import { useI18n } from "../i18n";
import { linkText } from "../i18n/served";
import { isDevelopmentItem } from "../queue/order";
import { POLL_MS } from "../queue/use-desk";
import { RunDisclosure, State } from "../wall/live-detail";

function useDelegated(client: DeskClient) {
  const [snapshot, setSnapshot] = useState<LiveWorkSnapshot | null>();
  useEffect(() => {
    let request: AbortController | undefined;
    function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => {
        controller.abort();
        setSnapshot(null);
      }, POLL_MS / 2);
      controller.signal.addEventListener("abort", () => { clearTimeout(timeout); });
      void client.liveWork(controller.signal).then(result => {
        clearTimeout(timeout);
        if (!controller.signal.aborted) setSnapshot(result.ok ? result.data : null);
      });
    }
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => {
      clearInterval(timer);
      request?.abort();
    };
  }, [client]);
  return snapshot;
}

function taskEvidence(run: LiveWorkRun, cards: ReadonlyMap<string, DeskItem> | null) {
  if (run.source !== "ranger" || run.state !== "waiting" || run.waitingOn !== "principal" || !run.attentionKey) return {};
  if (!cards) return { notice: "delegated.unavailable" } as const;
  const card = cards.get(run.attentionKey);
  if (card?.freshness === "stale") return { notice: "delegated.stale" } as const;
  if (card?.freshness && card.freshness !== "fresh") return { notice: "delegated.unavailable" } as const;
  return { card };
}

function WorkRow({ run, card, notice, clock }: { run: LiveWorkRun; card?: DeskItem; notice?: "delegated.unavailable" | "delegated.stale"; clock: Intl.DateTimeFormat }) {
  const i18n = useI18n();
  const { t } = i18n;
  const source = t(`wall.live.${run.source}`);
  const title = card?.title ?? run.title ?? run.project ?? run.worker ?? source;
  const session = run.openSession && sessionTarget(run.openSession) ? safeHref(new URL(run.openSession, window.location.origin).href) : undefined;
  return <RunDisclosure summary={<>
    <strong>{title}</strong>{" · "}
    {card?.kind === "agent-blocked" && <>{t("delegated.blocked")} · </>}
    {card?.kind === "agent-failed" && <>{t("wall.live.failed")} · </>}
    <State run={run} />
  </>}>
    <p>{[source, run.worker, run.project, run.phase].filter(Boolean).join(" · ")}</p>
    {run.lastEvidenceAt !== undefined && <p>{t("delegated.evidence", { when: clock.format(run.lastEvidenceAt) })}</p>}
    {run.activity && <p>{run.activity}</p>}
    {run.state === "waiting" && run.waitingOn === "other" && <p>{t("delegated.other")}</p>}
    {notice ? <p role="status">{t(notice)}</p> : run.state === "waiting" && !card && !run.activity && <p>{t("delegated.noReason")}</p>}
    {card && <>
      <p>{card.why}</p>
      {card.detail.summary && card.detail.summary !== card.why && <p>{card.detail.summary}</p>}
      {card.suggestion && <p>{card.suggestion}</p>}
      {card.detail.links.map((link, index) => {
        const href = link.kind === "issue" ? safeHref(link.url) : undefined;
        return href && <a key={index} href={href} target="_blank" rel="noopener noreferrer">{linkText(link, i18n)}</a>;
      })}
    </>}
    {run.criteria?.map(criterion => {
      const evidence = criterion.evidence;
      const href = evidence?.href?.startsWith("https://") && evidenceTarget(evidence.href) ? safeHref(evidence.href) : undefined;
      return evidence && <p key={criterion.id}>{criterion.label} · {evidence.summary}{" "}
        {href && <a href={href} target="_blank" rel="noopener noreferrer">{t("wall.live.evidence")}</a>}
      </p>;
    })}
    {session && <a href={session} target="_blank" rel="noopener noreferrer">{t("wall.live.open")}</a>}
  </RunDisclosure>;
}

function Readings({ client, items }: { client: DeskClient; items: readonly DeskItem[] | null }) {
  const { t, locale } = useI18n();
  const snapshot = useDelegated(client);
  if (!snapshot) return <p role="status">{t(snapshot === null ? "delegated.failed" : "wall.live.checking")}</p>;
  const clock = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const missing = snapshot.sources.filter(row => row.state === "unavailable").map(row => t(`wall.live.${row.source}`));
  const cards = items && new Map(items.filter(item => item.source === "ranger" && isDevelopmentItem(item)).map(item => [item.key, item]));
  return <>
    <p className="faint">{t("delegated.observed", { when: clock.format(snapshot.observedAt) })}</p>
    {missing.length > 0 && <p role="status">{t("delegated.missing", { sources: missing.join(", ") })}</p>}
    {snapshot.runs.length === 0 && !missing.length && <p>{t("wall.live.noRuns")}</p>}
    {snapshot.runs.map(run => <WorkRow key={run.id} run={run} {...taskEvidence(run, cards)} clock={clock} />)}
  </>;
}

export function Delegated({ client, items }: { client: DeskClient; items: readonly DeskItem[] | null }) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  return <div className="delegated">
    <button type="button" className="btn quiet" aria-expanded={open} onClick={() => { setOpen(!open); }}>{t(open ? "delegated.back" : "delegated.title")}</button>
    {open && <section aria-label={t("delegated.title")}><Readings client={client} items={items} /></section>}
  </div>;
}
