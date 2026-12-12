import { useRef, useState } from "react";
import type { LiveWorkRun, LiveWorkSnapshot } from "@desk/types";
import { useI18n } from "../i18n";

const PIN = "threva.wall.pin";

function readPin() {
  try {
    return window.localStorage.getItem(PIN);
  } catch {
    return null;
  }
}

export function RunDetails({ run, observedAt }: { run: LiveWorkRun; observedAt: number }) {
  const { t } = useI18n();
  const end = run.state === "completed" ? run.endedAt : observedAt;
  const elapsed = run.startedAt === undefined ? null : t("wall.live.elapsed", { count: Math.floor((end - run.startedAt) / 60_000) });
  return <div className="live-details">
    <p>{[t(`wall.live.${run.source}`), run.worker, run.project, run.phase, elapsed].filter(Boolean).join(" · ")}</p>
    {run.activity && <p>{run.activity}</p>}
  </div>;
}

function State({ run }: { run: LiveWorkRun }) {
  const { t } = useI18n();
  const state = run.state === "waiting" && run.waitingOn === "principal" ? "principal" : run.state;
  return <span className="live-state" data-state={run.state}>
    {t(`wall.live.${state}`)}{run.state === "completed" && <> · {t(`wall.live.${run.outcome}`)}</>}
  </span>;
}

function Coverage({ snapshot }: { snapshot: LiveWorkSnapshot }) {
  const { t } = useI18n();
  const occupied = new Set(snapshot.runs.map(run => run.source));
  return <ul className="live-coverage">
    {snapshot.sources.map(({ source, state }) => {
      const status = state === "ready" && !occupied.has(source) ? "idle" : state;
      return <li key={source} data-state={status}>{t(`wall.live.${source}`)} · {t(`wall.live.${status}`)}</li>;
    })}
  </ul>;
}

export function LiveOverview({ snapshot }: { snapshot: LiveWorkSnapshot | null | undefined }) {
  const { t } = useI18n();
  const [pin, setPin] = useState(readPin);
  const focus = useRef<HTMLHeadingElement>(null);
  const selected = pin ?? snapshot?.spotlightRunId;
  const spotlight = snapshot?.runs.find(run => run.id === selected);
  const others = snapshot?.runs.filter(run => run.id !== selected) ?? [];
  const title = (run: LiveWorkRun) => run.title ?? run.project ?? run.worker ?? t(`wall.live.${run.source}`);

  function changePin(id: string | null) {
    setPin(id);
    focus.current?.focus();
    try {
      if (id === null) window.localStorage.removeItem(PIN);
      else window.localStorage.setItem(PIN, id);
    } catch {
      return;
    }
  }

  const pinButton = (run: LiveWorkRun) => <button type="button" className="btn"
    aria-label={t("wall.live.pinLabel", { title: title(run) })} onClick={() => { changePin(run.id); }}>{t("wall.live.pin")}</button>;

  return <section className="wall-live" aria-labelledby="wall-live">
    <header>
      <h2 id="wall-live" tabIndex={-1} ref={focus}>{t("wall.live.title")}</h2>
      {snapshot ? <Coverage snapshot={snapshot} /> : <p data-state={snapshot === null ? "unavailable" : "checking"}>
        {t(snapshot === null ? "wall.live.unavailable" : "wall.live.checking")}
      </p>}
    </header>
    {(snapshot ?? pin) && <div className="live-lanes">
      <div className="live-spotlight">
        <div className="live-row">
          <h3>{t(pin ? "wall.live.pinned" : "wall.live.spotlight")}</h3>
          {spotlight && <State run={spotlight} />}
          {pin ? <button className="btn" type="button" onClick={() => { changePin(null); }}>{t("wall.live.unpin")}</button>
            : spotlight && pinButton(spotlight)}
        </div>
        {spotlight && snapshot ? <>
          <strong>{title(spotlight)}</strong>
          <RunDetails run={spotlight} observedAt={snapshot.observedAt} />
        </> : <p>{t(pin ? snapshot === undefined ? "wall.live.checking" : "wall.live.missing" : "wall.live.none")}</p>}
      </div>
      {snapshot && <div className="live-others">
        <h3>{t("wall.live.others")}</h3>
        {others.length === 0 && <p>{t("wall.live.empty")}</p>}
        {others.map(run => <div key={run.id} className="live-row">
          <details>
            <summary><State run={run} /> {title(run)}</summary>
            <RunDetails run={run} observedAt={snapshot.observedAt} />
          </details>
          {pinButton(run)}
        </div>)}
      </div>}
    </div>}
  </section>;
}
