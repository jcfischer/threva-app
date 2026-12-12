import { ReleasedProjects } from "./released-projects";
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { watchWall, type WallSelection, type WallSnapshot, type WallState } from "@desk/wall";
import { useI18n, type TextKey } from "../i18n";
import { PairDisplay } from "./pair";
import { LivePreferences } from "./live-preferences";
import { StrategyFilters } from "./strategy-filters";
import { isStrategyPanel, StrategyPanel } from "./strategy";
import { firstPortfolioPanel, portfolio } from "./portfolio";
import { modes, type Mode, PortfolioView, RelatedSessions } from "./portfolio-views";
import { OperationalPanel } from "./operational";

const PRIVACY_KEY = "threva.wall.hidden";

function preventRepeatedActivation(event: ReactKeyboardEvent<HTMLButtonElement>) {
  if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
}

function readHidden() {
  try {
    return window.sessionStorage.getItem(PRIVACY_KEY) === "true";
  } catch {
    return true;
  }
}

function storeHidden(hidden: boolean) {
  try {
    if (hidden) window.sessionStorage.setItem(PRIVACY_KEY, "true");
    else window.sessionStorage.removeItem(PRIVACY_KEY);
    return true;
  } catch {
    return false;
  }
}

function WallClock() {
  const { time, date } = useI18n();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => { setNow(new Date()); }, 1000);
    return () => { clearInterval(timer); };
  }, []);
  return <div className="wall-clock">
    <time dateTime={now.toISOString()}>{time(now)}</time>
    <p>{date(now)}</p>
  </div>;
}

export function Wall({ watch = watchWall }: { watch?: typeof watchWall }) {
  const { t } = useI18n();
  const surface = useRef<HTMLElement>(null);
  const privacyControl = useRef<HTMLButtonElement>(null);
  const [hidden, setHidden] = useState(readHidden);
  const [privacySaved, setPrivacySaved] = useState(true);
  const moveFocus = useRef(hidden);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);

  useEffect(() => {
    setFullscreenAvailable(document.fullscreenEnabled &&
      typeof surface.current?.requestFullscreen === "function" && typeof document.exitFullscreen === "function");
    const changed = () => { setFullscreen(document.fullscreenElement === surface.current); };
    document.addEventListener("fullscreenchange", changed);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
    };
  }, []);

  const hiddenTitle = t("wall.privacy.hidden");
  useLayoutEffect(() => {
    if (moveFocus.current) {
      privacyControl.current?.focus();
      moveFocus.current = false;
    }
    if (hidden) {
      const previousTitle = document.title;
      document.title = hiddenTitle;
      return () => { document.title = previousTitle; };
    }
  }, [hidden, hiddenTitle]);

  function changePrivacy(next: boolean) {
    moveFocus.current = true;
    setPrivacySaved(storeHidden(next));
    setHidden(next);
  }

  useEffect(() => {
    function hideWithKey(event: KeyboardEvent) {
      if (hidden || event.defaultPrevented || event.repeat || event.isComposing ||
          (event.target instanceof window.HTMLInputElement && event.target.type === "password") ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== "p") return;
      event.preventDefault();
      changePrivacy(true);
    }
    window.addEventListener("keydown", hideWithKey);
    return () => { window.removeEventListener("keydown", hideWithKey); };
  }, [hidden]);

  async function toggleFullscreen() {
    const element = surface.current;
    if (!element) return;
    setFullscreenFailed(false);
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      setFullscreenFailed(true);
    }
  }

  const storageNotice = !privacySaved && <p role="status">{t("wall.privacy.storage")}</p>;
  const hide = <button type="button" className="btn" ref={privacyControl} aria-keyshortcuts="P" onKeyDown={preventRepeatedActivation} onClick={() => { changePrivacy(true); }}>{t("wall.privacy.hide")}</button>;

  const controls = <div className="wall-fullscreen">
    {hide}
    <button type="button" className="btn" disabled={!fullscreenAvailable} onClick={() => void toggleFullscreen()}>{t(fullscreen ? "wall.fullscreen.exit" : "wall.fullscreen.enter")}</button>
    {storageNotice}
    {fullscreenFailed && <p role="status">{t("wall.fullscreen.unavailable")}</p>}
  </div>;

  return <LivePreferences><main className="wall" ref={surface}>
    {hidden ? <div className="wall-curtain">
      <h1>{hiddenTitle}</h1>
      <button type="button" className="btn" ref={privacyControl}
        onKeyDown={preventRepeatedActivation}
        onClick={() => { changePrivacy(false); }}>{t("wall.privacy.reveal")}</button>
      {storageNotice}
    </div> : <WallContent watch={watch} controls={controls} />}
  </main></LivePreferences>;
}

const messages = {
  checking: "wall.connection.checking",
  upgrade: "wall.connection.upgrade",
  ready: "wall.connection.ready",
  denied: "wall.connection.denied",
  hidden: "wall.privacy.hidden",
  unavailable: "wall.connection.failed",
} satisfies Record<WallState["state"], TextKey>;

function WallContent({ watch, controls }: { watch: typeof watchWall; controls: ReactNode }) {
  const { t } = useI18n();
  const [selection, setSelection] = useState<WallSelection>({});
  const [result, publish] = useState<WallState>({ state: "checking" });
  const restart = () => { setSelection(current => ({ ...current })); };

  useLayoutEffect(() => {
    let stop: (() => void) | undefined;
    function hide() {
      stop?.();
      stop = undefined;
    }
    function reveal() {
      if (!document.hidden && !stop) stop = watch(selection, publish);
    }
    function visibility() {
      if (document.hidden) hide();
      else reveal();
    }
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", reveal);
    document.addEventListener("visibilitychange", visibility);
    visibility();
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", reveal);
      document.removeEventListener("visibilitychange", visibility);
      hide();
    };
  }, [selection, watch]);

  const { state } = result;
  const snapshot = result.state === "ready" ? result.snapshot : null;
  return <>
    <header className="wall-header">
      <div>
        <h1>{t("wall.title")}{snapshot && <small>{t(`display.${snapshot.audience}`)}</small>}</h1>
        <p className="wall-status" id="status" role="status" data-state={state}>{t(messages[state])}</p>
      </div>
      {(snapshot?.panels.some(panel => isStrategyPanel(panel.id)) ?? state === "checking") &&
        <StrategyFilters selection={selection} onSelect={setSelection} />}
      <WallClock />
      {controls}
      {(state === "ready" || state === "denied" || state === "unavailable") && <PairDisplay onPaired={restart} />}
    </header>
    {snapshot && <WallPresentation key={snapshot.audience} snapshot={snapshot} />}
  </>;
}

export function WallPresentation({ snapshot }: { snapshot: WallSnapshot }) {
  const { t } = useI18n();
  const [exploring, setExploring] = useState(false);
  const expanded = exploring && snapshot.panels.some(panel => panel.id === "live-work");
  const panels = snapshot.panels.filter(panel => !expanded || panel.id === "live-work");
  const [mode, setMode] = useState<Mode>("panels");
  const [selection, select] = useState<string>();
  const { strategy } = snapshot;
  const first = strategy && firstPortfolioPanel(panels);
  const data = mode === "panels" && !selection ? undefined : portfolio(snapshot, selection);
  const control = useRef<HTMLSelectElement>(null);
  const refocus = useRef(false);
  const focused = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const removed = focused.current && !focused.current.isConnected;
    if (removed) focused.current = null;
    if (refocus.current || (removed && document.activeElement === document.body)) control.current?.focus();
    refocus.current = false;
  });
  if (selection && !data?.selected) select(undefined);
  if (!data && mode !== "panels") setMode("panels");
  function switchView(next: Mode) {
    refocus.current = true;
    setMode(next);
  }
  function choose(id?: string) {
    if (!id) refocus.current = true;
    select(id === selection ? undefined : id);
  }
  const interaction = { selected: data?.selected, choose };
  const tools = <div className="portfolio-tools">
    <select ref={control} aria-label={t("wall.portfolio.view")} value={mode} onChange={event => {
      const next = modes.find(item => item === event.currentTarget.value);
      if (next) switchView(next);
    }}>
      {modes.map(item => <option key={item} value={item}>{t(`wall.portfolio.${item}`)}</option>)}
    </select>
    {data?.selected && <button className="btn" type="button" onClick={() => { choose(); }}>{t("wall.portfolio.clear")}</button>}
  </div>;
  const filtered = strategy && data?.selected
    ? { ...strategy, records: data.records, work: data.work, exceptions: data.exceptions } : strategy;
  const mapped = data && filtered && mode !== "panels"
    ? <PortfolioView interaction={{ data, choose }} strategy={filtered} tools={tools} mode={mode} /> : null;
  return <div className="wall-grid" data-exploring={expanded} onFocus={event => {
    focused.current = event.target.closest(".strategy-panel") ? event.target : null;
  }} onKeyDown={event => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (selection) choose();
    else if (mapped) switchView("panels");
  }}>
    {mapped ?? panels.map(({ id, x, y, w, h }) => <div className="wall-slot" key={id} data-panel={id}
      style={expanded ? undefined : { gridColumn: `${x + 1} / span ${w}`, gridRow: `${y + 1} / span ${h}` }}>
      {isStrategyPanel(id) ? <StrategyPanel id={id} strategy={filtered} interaction={interaction} tools={first?.id === id && tools}>
        {id === "projects" && !!snapshot.portfolio?.projects.length && !data?.selected &&
          <ReleasedProjects key={snapshot.audience} release={snapshot.portfolio} />}
        {id === "projects" && data?.selected && !panels.some(panel => panel.id === "live-work") && <RelatedSessions data={data} />}
      </StrategyPanel>
        : id === "live-work" && data?.selected ? <section className="wall-panel strategy-panel"><RelatedSessions data={data} /></section>
        : <OperationalPanel id={id} snapshot={snapshot} exploring={expanded} navigate={setExploring} />}
    </div>)}
    {!panels.length && <p className="wall-neutral">{t("wall.neutral")}</p>}
  </div>;
}
