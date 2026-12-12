import { useState, type ReactNode } from "react";
import { useLivePreferences } from "./live-preferences";
import { safeHref } from "@desk/safe-link";
import { sessionTarget } from "@desk/live-work";
import type { LiveWorkRun } from "@desk/types";
import { useI18n } from "../i18n";

export function useRunTitle() {
  const detail = useLivePreferences().detail.value;
  const { t } = useI18n();
  return (run: LiveWorkRun) => (detail === "minimal" ? undefined : run.title) ?? run.project ?? run.worker ?? t(`wall.live.${run.source}`);
}

export function RunDetails({ run, observedAt, inspect = false }: { run: LiveWorkRun; observedAt: number; inspect?: boolean }) {
  const { t } = useI18n();
  const detail = useLivePreferences().detail.value;
  const end = run.state === "completed" ? run.endedAt : observedAt;
  const elapsed = run.startedAt === undefined ? null : t("wall.live.elapsed", { count: Math.floor((end - run.startedAt) / 60_000) });
  const fields = [t(`wall.live.${run.source}`), run.worker, run.project];
  if (detail !== "minimal") fields.push(run.phase, elapsed ?? undefined);
  const target = inspect && detail !== "minimal" && run.openSession && sessionTarget(run.openSession)
    ? safeHref(new URL(run.openSession, window.location.origin).href) : undefined;

  return <div className="live-details">
    <p>{fields.filter(Boolean).join(" · ")}</p>
    {detail !== "minimal" && run.activity && <p>{run.activity}</p>}
    {detail === "rich" && <dl className="live-rich">
      {run.toolLabels?.length ? <><dt>{t("wall.live.tools")}</dt><dd>{run.toolLabels.join(", ")}</dd></> : null}
      {run.fileBasenames?.length ? <><dt>{t("wall.live.files")}</dt><dd>{run.fileBasenames.join(", ")}</dd></> : null}
      {run.branch && <><dt>{t("wall.live.branch")}</dt><dd>{run.branch}</dd></>}
      {run.pullRequest && <><dt>{t("wall.live.pr")}</dt><dd>#{run.pullRequest}</dd></>}
      {run.milestones?.length ? <><dt>{t("wall.live.milestones")}</dt><dd>{run.milestones.join(" · ")}</dd></> : null}
    </dl>}
    {target && <a className="wall-link" href={target} target="_blank" rel="noopener noreferrer">{t("wall.live.open")}</a>}
  </div>;
}

export function State({ run }: { run: LiveWorkRun }) {
  const { t } = useI18n();
  const state = run.state === "waiting" && run.waitingOn === "principal" ? "principal" : run.state;
  return <span className="live-state" data-state={run.state}>
    {t(`wall.live.${state}`)}{run.state === "completed" && <> · {t(`wall.live.${run.outcome}`)}</>}
  </span>;
}

export function RunDisclosure({ summary, children, className, initiallyOpen = false }: {
  summary: ReactNode;
  children: ReactNode;
  className?: string;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return <details className={className} open={open} onToggle={event => { setOpen(event.currentTarget.open); }}>
    <summary>{summary}</summary>
    {open && children}
  </details>;
}
