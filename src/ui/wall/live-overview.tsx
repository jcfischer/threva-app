import { LiveExplorer } from "./live-explorer";
import { useLivePreferences } from "./live-preferences";
import { RunDetails, State, useRunTitle } from "./live-detail";
import { useRef } from "react";
import type { LiveWorkRun, LiveWorkSnapshot } from "@desk/types";
import { useI18n } from "../i18n";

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

export function LiveOverview({ snapshot, exploring, navigate }: {
  snapshot: LiveWorkSnapshot | null | undefined;
  exploring: boolean;
  navigate: (exploring: boolean) => void;
}) {
  const { detail, pin: selection, saved } = useLivePreferences();
  const { t } = useI18n();
  const pin = selection.value;
  const focus = useRef<HTMLHeadingElement>(null);
  const selected = pin ?? snapshot?.spotlightRunId;
  const spotlight = snapshot?.runs.find(run => run.id === selected);
  const others = snapshot?.runs.filter(run => run.id !== selected) ?? [];
  const title = useRunTitle();

  function changePin(id: string | null) {
    selection.choose(id);
    focus.current?.focus();
  }

  const pinButton = (run: LiveWorkRun) => <button type="button" className="btn"
    aria-label={t("wall.live.pinLabel", { title: title(run) })} onClick={() => { changePin(run.id); }}>{t("wall.live.pin")}</button>;

  return <section className="wall-live" aria-labelledby="wall-live">
    <header>
      <h2 id="wall-live" tabIndex={-1} ref={focus}>{t("wall.live.title")}</h2>
      <label>{t("wall.live.detail")}
        <select value={detail.value} onChange={event => { detail.choose(event.currentTarget.value); }}>
          <option value="minimal">{t("wall.live.minimal")}</option>
          <option value="operational">{t("wall.live.operational")}</option>
          <option value="rich">{t("wall.live.rich")}</option>
        </select>
      </label>
      {(snapshot ?? exploring) && <button className="btn" type="button" onClick={() => { navigate(!exploring); }}>
        {t(exploring ? "wall.live.back" : "wall.live.explore")}
      </button>}
      {!saved && <p role="status">{t("wall.privacy.storage")}</p>}
      {snapshot ? <Coverage snapshot={snapshot} /> : <p data-state={snapshot === null ? "unavailable" : "checking"}>
        {t(snapshot === null ? "wall.live.unavailable" : "wall.live.checking")}
      </p>}
    </header>
    {exploring ? <>
      {pin && <div className="live-row live-pin">
        <strong>{t("wall.live.pinned")}</strong>
        {spotlight ? <><State run={spotlight} /> {title(spotlight)}</> : t("wall.live.missing")}
        <button className="btn" type="button" onClick={() => { changePin(null); }}>{t("wall.live.unpin")}</button>
      </div>}
      {snapshot && <LiveExplorer snapshot={snapshot} pinButton={run => pin === run.id ? <span>{t("wall.live.pinned")}</span> : pinButton(run)} />}
    </> : (snapshot ?? pin) && <div className="live-lanes">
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
