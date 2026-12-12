import { arrangePlacements, Placement, StandalonePlacements } from "./live-placement";
import { LiveExplorer } from "./live-explorer";
import { useLivePreferences } from "./live-preferences";
import { RunProgress } from "./live-progress";
import { RunDisclosure, RunDetails, State, useRunTitle } from "./live-detail";
import { useRef, useState } from "react";
import type { LiveWorkRun, LiveWorkSnapshot, PlacementSnapshot } from "@desk/types";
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

export function LiveOverview({ snapshot, placement, exploring, navigate }: {
  placement?: PlacementSnapshot | null;
  snapshot: LiveWorkSnapshot | null | undefined;
  exploring: boolean;
  navigate: (exploring: boolean) => void;
}) {
  const { detail, saved } = useLivePreferences();
  const { t } = useI18n();
  const placements = arrangePlacements(snapshot, placement);
  const hasRequests = placements.standalone.length > 0;
  const hasContent = !!snapshot || hasRequests;
  const [pin, setPin] = useState<string | null>(null);
  const focus = useRef<HTMLHeadingElement>(null);
  const selected = pin ?? snapshot?.spotlightRunId;
  const spotlight = snapshot?.runs.find(run => run.id === selected);
  const others = snapshot?.runs.filter(run => run.id !== selected) ?? [];
  const title = useRunTitle();

  const children = Map.groupBy(snapshot?.runs ?? [], run => run.parentRunId);
  function progress(run: LiveWorkRun) {
    const ready = snapshot?.sources.some(row => row.source === run.source && row.state === "ready") ?? false;
    return <RunProgress run={run} ready={ready} />;
  }

  function breakdown(run: LiveWorkRun, observedAt: number) {
    return <>
      <RunDetails run={run} observedAt={observedAt} />
      {progress(run)}
      {children.get(run.id)?.map(child => <div key={child.id} className="live-breakdown">
        <b>{t("wall.live.child", { title: title(child) })}</b> <State run={child} />
        <RunDetails run={child} observedAt={observedAt} />
        {progress(child)}
      </div>)}
    </>;
  }

  function changePin(id: string | null) {
    setPin(id);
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
      {(hasContent || exploring) && <button className="btn" type="button" onClick={() => { navigate(!exploring); }}>
        {t(exploring ? "wall.live.back" : "wall.live.explore")}
      </button>}
      {!saved && <p role="status">{t("wall.privacy.storage")}</p>}
      {(placement === null || placement?.coverage === "unavailable") && <span data-state="unavailable">{t("wall.placement.unavailable")}</span>}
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
      {snapshot ? <LiveExplorer snapshot={snapshot} placements={placements} pinButton={run => pin === run.id ? <span>{t("wall.live.pinned")}</span> : pinButton(run)} />
        : <div className="live-explorer"><StandalonePlacements items={placements.standalone} inspect /></div>}
    </> : (hasContent || pin) && <div className="live-lanes">
      <div className="live-spotlight">
        <div className="live-row">
          <h3>{t(pin ? "wall.live.pinned" : "wall.live.spotlight")}</h3>
          {spotlight && <State run={spotlight} />}
          {pin ? <button className="btn" type="button" onClick={() => { changePin(null); }}>{t("wall.live.unpin")}</button>
            : spotlight && pinButton(spotlight)}
        </div>
        {spotlight && snapshot ? <>
          <strong>{title(spotlight)}</strong>
          <Placement item={placements.matched.get(spotlight.id)} />
          {breakdown(spotlight, snapshot.observedAt)}
        </> : <p>{t(pin ? snapshot === undefined ? "wall.live.checking" : "wall.live.missing" : "wall.live.none")}</p>}
      </div>
      {hasContent && <div className="live-others">
        {(!hasRequests || others.length > 0) && <h3>{t("wall.live.others")}</h3>}
        {!hasRequests && others.length === 0 && <p>{t("wall.live.empty")}</p>}
        {snapshot && others.map(run => <div key={run.id} className="live-row">
          <RunDisclosure summary={<><State run={run} /> {title(run)}<Placement item={placements.matched.get(run.id)} /></>}>
            {breakdown(run, snapshot.observedAt)}
          </RunDisclosure>
          {pinButton(run)}
        </div>)}
        <StandalonePlacements items={placements.standalone} />
      </div>}
    </div>}
  </section>;
}
