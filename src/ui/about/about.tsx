import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { buildInfo, CORTEX_REPO, releaseUrl, THREVA_REPO, type BuildInfo } from "./build-info";

export function AboutPanel({ info = buildInfo }: { info?: BuildInfo }) {
  const { t } = useI18n();
  return (
    <div className="about-panel" id="about-panel" role="region" aria-label={t("about.title")}>
      <dl>
        <dt>{t("about.threva")}</dt>
        <dd>{info.threvaTag
          ? <a href={releaseUrl(THREVA_REPO, info.threvaTag)} target="_blank" rel="noreferrer">{info.threvaTag}</a>
          : <>{t("about.devBuild")} <a href={THREVA_REPO} target="_blank" rel="noreferrer">{THREVA_REPO}</a></>}</dd>
        <dt>{t("about.cortex")}</dt>
        <dd>{info.cortexTag
          ? <a href={releaseUrl(CORTEX_REPO, info.cortexTag)} target="_blank" rel="noreferrer">{info.cortexTag}</a>
          : <>{t("about.devBuild")} <a href={CORTEX_REPO} target="_blank" rel="noreferrer">{CORTEX_REPO}</a></>}</dd>
        <dt>{t("about.source")}</dt>
        <dd>{info.sourceDir ? <code>{info.sourceDir}</code> : t("about.devBuild")}</dd>
      </dl>
    </div>
  );
}

export function AccountMenu({ info, onSettings }: { info?: BuildInfo; onSettings: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<"menu" | "about" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(null); };
    const onPointer = (event: MouseEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);
  return (
    <div className="about" ref={root}>
      <button type="button" className="about-toggle" aria-expanded={open !== null} aria-controls="account-menu" onClick={() => { setOpen(value => (value ? null : "menu")); }}>{t("menu.account")}</button>
      {open === "menu" && <div className="account-menu" id="account-menu" role="group" aria-label={t("menu.account")}>
        <button type="button" onClick={() => { setOpen(null); onSettings(); }}>{t("menu.settings")}</button>
        <button type="button" onClick={() => { setOpen("about"); }}>{t("about.title")}</button>
      </div>}
      {open === "about" && <AboutPanel info={info} />}
    </div>
  );
}
