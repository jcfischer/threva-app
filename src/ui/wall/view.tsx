import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DeskClient } from "@desk/client";
import type { Startup } from "@desk/startup";
import { useI18n } from "../i18n";
import { LivePreferences } from "./live-preferences";
import { LiveOverview } from "./live-overview";
import { useLiveWork, usePlacement } from "./use-live-work";
import { WallAttention } from "./attention";
import { WallNext } from "./next";
import { WallNow } from "./now";
import { WallData } from "./data";
import { useWallData, type WallReadings } from "./use-wall-data";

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

export function Wall({ client, startup }: { client: DeskClient; startup: Startup }) {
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
    </div> : startup.state === "refused" ? <div>
      <p className="wall-status" role="alert">{t("startup.version", { built: startup.built, found: startup.found })}</p>
      {hide}
      {storageNotice}
    </div> : startup.state === "ready" ? <WallContent client={client} controls={controls} />
      : <WallLayout controls={controls} status={<p className="wall-status" data-state={startup.state} role="status">{t(`wall.connection.${startup.state}`)}</p>} />}
  </main></LivePreferences>;
}

function WallContent({ client, controls }: { client: DeskClient; controls: ReactNode }) {
  const data = useWallData(client);
  const live = useLiveWork(client);
  const placement = usePlacement(client);
  return <WallLayout placement={placement} live={live} controls={controls} status={<WallData data={data} />} data={data} />;
}

function WallLayout({ controls, status, data, live, placement }: { placement?: ReturnType<typeof usePlacement>; live?: ReturnType<typeof useLiveWork>; controls: ReactNode; status: ReactNode; data?: WallReadings }) {
  const { t } = useI18n();
  const [exploring, setExploring] = useState(false);
  return <>
    <header className="wall-header">
      <div>
        <h1>{t("wall.title")}</h1>
        {!exploring && status}
      </div>
      <WallClock />
      {controls}
    </header>
    {!exploring && <WallPanels data={data} live={live} />}
    {data && <LiveOverview placement={placement} snapshot={live} exploring={exploring} navigate={setExploring} />}
  </>;
}

function WallPanels({ data, live }: { data?: WallReadings; live?: ReturnType<typeof useLiveWork> }) {
  const { t } = useI18n();
  return <div className="wall-panels">
    <section className="wall-panel" aria-labelledby="wall-needs">
      <h2 id="wall-needs">{t("wall.panel.needs")}</h2>
      {data && <WallAttention data={data} live={live} />}
    </section>
    <section className="wall-panel" aria-labelledby="wall-now">
      <h2 id="wall-now">{t("wall.panel.now")}</h2>
      {data && <WallNow myDay={data.myDay} />}
    </section>
    <section className="wall-panel" aria-labelledby="wall-next">
      <h2 id="wall-next">{t("wall.panel.next")}</h2>
      {data && <WallNext desk={data.desk} />}
    </section>
  </div>;
}
