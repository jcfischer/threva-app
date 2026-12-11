import { useEffect, useRef, useState } from "react";
import type { Startup } from "@desk/startup";
import { useI18n } from "../i18n";

const PANELS = ["needs", "now", "next"] as const;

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

export function Wall({ startup }: { startup: Exclude<Startup, { state: "refused" }> }) {
  const { t } = useI18n();
  const surface = useRef<HTMLElement>(null);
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

  return <main className="wall" ref={surface}>
    <header className="wall-header">
      <div>
        <h1>{t("wall.title")}</h1>
        <p className="wall-status" data-state={startup.state} role="status">{t(`wall.connection.${startup.state}`)}</p>
      </div>
      <WallClock />
      <div className="wall-fullscreen">
        <button type="button" className="btn" disabled={!fullscreenAvailable} onClick={() => void toggleFullscreen()}>{t(fullscreen ? "wall.fullscreen.exit" : "wall.fullscreen.enter")}</button>
        {fullscreenFailed && <p role="status">{t("wall.fullscreen.unavailable")}</p>}
      </div>
    </header>
    <div className="wall-panels">
      {PANELS.map(panel => <section className="wall-panel" key={panel} aria-labelledby={`wall-${panel}`}>
        <h2 id={`wall-${panel}`}>{t(`wall.panel.${panel}`)}</h2>
      </section>)}
    </div>
  </main>;
}
