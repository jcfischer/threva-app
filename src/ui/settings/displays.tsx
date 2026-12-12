import { newRequestId } from "@desk/request-id";
import { LayoutEditor } from "./layout-editor";
import { useCallback, useEffect, useRef, useState } from "react";
import { approveDisplay, audiences, readDisplays, within, type Audience, type Challenge, type Command, type Display, type Displays } from "@desk/displays";
import { safeHref } from "@desk/safe-link";
import { useI18n } from "../i18n";

type Begin = (command: Command) => void;

function Levels({ label, levels, value, change }: {
  label: string; levels: readonly Audience[]; value: Audience; change: (v: Audience) => void;
}) {
  const { t } = useI18n();
  return <label>{label}<select value={value} onChange={event => {
    const next = levels.find(level => level === event.currentTarget.value);
    if (next) change(next);
  }}>
    {levels.map(level => <option key={level} value={level}>{t(`display.${level}`)}</option>)}
  </select></label>;
}

function Register({ begin }: { begin: Begin }) {
  const { t } = useI18n();
  const [ceiling, limit] = useState<Audience>("public");
  const [audience, choose] = useState<Audience>("public");
  const id = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);
  return <form className="settings-add" onSubmit={event => {
    event.preventDefault();
    if (id.current && name.current?.value.trim()) begin({
      op: "register", displayId: id.current.value, name: name.current.value.trim(), audience, ceiling,
    });
  }}>
    <label>{t("display.id")}<input ref={id} required pattern="[A-Za-z0-9][A-Za-z0-9_\-]{0,127}" /></label>
    <label>{t("display.name")}<input ref={name} required pattern=".*\S.*" maxLength={96} /></label>
    <Levels label={t("display.ceiling")} levels={audiences} value={ceiling} change={level => {
      limit(level);
      if (!within(level).includes(audience)) choose("public");
    }} />
    <Levels label={t("display.default")} levels={within(ceiling)} value={audience} change={choose} />
    <button className="btn pri">{t("display.register")}</button>
  </form>;
}

function DisplayRow({ display, begin, edit }: { display: Display; begin: Begin; edit: () => void }) {
  const { t } = useI18n();
  const { displayId, name, status, current, audience, ceiling } = display;
  const [level, choose] = useState(current);
  return <fieldset>
    <legend>{name} · {displayId}</legend>
    <p>{t(`display.${status}`)} {display.configured === 1 && t("display.configured")}</p>
    <p>{t("display.profile", { audience: t(`display.${audience}`), ceiling: t(`display.${ceiling}`) })}</p>
    <div className="settings-add">
      {status === "active" && <>
        <button className="btn" data-layout={displayId} onClick={edit}>{t("layout.edit")}</button>
        <Levels label={t("display.current", { level: t(`display.${current}`) })} levels={within(ceiling)} value={level} change={choose} />
        <button className="btn" disabled={current === level} onClick={() => { begin({ op: "setAudience", displayId, audience: level }); }}>{t("display.setAudience")}</button>
      </>}
      <button className="btn" onClick={() => { begin({ op: "rotate", displayId }); }}>{t("display.rotate")}</button>
      {status !== "inactive" && <button className="btn" onClick={() => { begin({ op: "revoke", displayId }); }}>{t("display.revoke")}</button>}
    </div>
  </fieldset>;
}

export function DisplaySettings() {
  const { t } = useI18n();
  const [target, edit] = useState<Display>();
  const trigger = useRef<string>("");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const close = useCallback((unknownOutcome: boolean) => {
    setUnconfirmed(unknownOutcome);
    edit(undefined);
  }, []);
  useEffect(() => {
    if (!target && trigger.current) document.querySelector<HTMLButtonElement>(`[data-layout="${trigger.current}"]`)?.focus();
  }, [target]);
  const [directory, setDirectory] = useState<Displays | null>();
  const [refresh, reload] = useState(0);
  const [command, begin] = useState<Command>();
  const [code, show] = useState<Challenge>();
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  const otp = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  useEffect(() => {
    if (!refresh) return;
    const controller = new AbortController();
    void readDisplays(controller.signal).then(data => {
      if (!controller.signal.aborted) setDirectory(data);
    });
    return () => { controller.abort(); };
  }, [refresh]);
  useEffect(() => {
    const clear = () => {
      generation.current++;
      begin(undefined);
      show(undefined);
    };
    window.addEventListener("pagehide", clear);
    return () => {
      generation.current++;
      window.removeEventListener("pagehide", clear);
    };
  }, []);
  useEffect(() => {
    if (!code) return;
    const timer = window.setTimeout(() => { show(undefined); }, Math.max(0, code.deadline - Date.now()));
    return () => { window.clearTimeout(timer); };
  }, [code]);
  const load = () => {
    setDirectory(undefined);
    reload(n => n + 1);
  };
  const start: Begin = next => {
    fail(false);
    show(undefined);
    begin(next);
  };
  if (target) return <section className="settings-section display-settings">
    <h2>{t("display.title")}</h2>
    <LayoutEditor display={target} close={close} />
  </section>;
  return <section className="settings-section display-settings">
    <h2>{t("display.title")}</h2>
    <p>{t("display.intro")}</p>
    {unconfirmed && <p role="status">{t("layout.unconfirmed")}</p>}
    {directory === null && <p role="alert">{t("display.unavailable")}</p>}
    {failed && <p role="alert">{t("display.failed")}</p>}
    {code && <div role="status">
      <p>{t("display.once")}</p>
      <code>{code.challenge}</code>
      <button className="btn" onClick={() => { show(undefined); load(); }}>{t("display.done")}</button>
    </div>}
    {refresh && directory === undefined ? <p>{t("settings.loading")}</p> :
      !command && <button className="btn" onClick={() => { show(undefined); load(); }}>{t(refresh ? "display.refresh" : "display.manage")}</button>}
    {directory && <>
      <a className="btn quiet" href={safeHref(directory.origin)} target="_blank" rel="noopener noreferrer">{t("wall.open")}</a>
      {command ? <form className="settings-add" autoComplete="off" onSubmit={event => {
        event.preventDefault();
        if (busy || !otp.current) return;
        const value = otp.current.value;
        otp.current.value = "";
        const current = generation.current;
        wait(true);
        void approveDisplay(command, value, newRequestId()).then(result => {
          wait(false);
          load();
          begin(undefined);
          fail(!result);
          if (current === generation.current && result && "challenge" in result) show(result);
        });
      }}>
        <p><strong>{t(`display.${command.op}`)} · {command.displayId}</strong>
          {command.op === "register" && <> · {command.name} · {t("display.profile", { audience: t(`display.${command.audience}`), ceiling: t(`display.${command.ceiling}`) })}</>}
          {command.op === "setAudience" && <> · {t(`display.${command.audience}`)}</>}
          {command.op === "rotate" && <> · {t("display.reset")}</>}
        </p>
        <label>{t("display.otp")}<input ref={otp} type="password" required autoComplete="off" inputMode="numeric" pattern="[0-9]{6}" disabled={busy} /></label>
        <button className="btn pri" disabled={busy}>{t("display.confirm")}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => { begin(undefined); }}>{t("display.cancel")}</button>
      </form> : <>
        {directory.displays.map(display => <DisplayRow key={display.displayId} display={display} begin={start} edit={() => {
          show(undefined);
          trigger.current = display.displayId;
          edit(display);
        }} />)}
        <Register begin={start} />
      </>}
    </>}
  </section>;
}
