import { useEffect, useRef, useState } from "react";
import { newRequestId, type RequestId } from "@desk/request-id";
import { readDisplays, type Display } from "@desk/displays";
import { fitsSnapshotAudience } from "@desk/wall-grid";
import { presetIds, requestLayouts, validDraft, type WallLayout, type WallLayoutDocument, type WallLayoutResponse } from "@desk/wall-layout";
import { useI18n, type TextKey } from "../i18n";
import { LayoutGrid } from "./layout-grid";

function Collection({ data, audience, edit }: { data: WallLayoutResponse; audience: Display["current"]; edit: (doc: WallLayoutDocument) => void }) {
  const { t } = useI18n();
  const { document: doc, presets } = data;
  const [id, select] = useState(doc.active);
  const layout = doc.layouts.find(l => l.id === id) ?? doc.layouts[0];
  const [preset, choose] = useState(layout.preset);
  const [resets, reset] = useState(0);
  const [badName, warn] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  function selectLayout(next: WallLayout) {
    select(next.id);
    choose(next.preset);
    warn(false);
    if (name.current) name.current.value = "";
  }
  function replace(next: WallLayout) {
    edit({ ...doc, layouts: doc.layouts.map(l => l === layout ? next : l) });
  }
  function label(action: "create" | "duplicate" | "rename") {
    const value = name.current?.value.trim().normalize() ?? "";
    const next = action === "rename" ? { ...layout, name: value } : {
      ...(action === "duplicate" ? layout : { preset, panels: presets[preset] }),
      id: "new:" + newRequestId(), name: value,
    };
    const layouts = action === "rename" ? doc.layouts.map(l => l === layout ? next : l) : [...doc.layouts, next];
    if (!validDraft({ ...doc, layouts })) {
      warn(true);
      name.current?.focus();
      return;
    }
    edit({ ...doc, layouts });
    selectLayout(next);
  }
  const active = layout.id === doc.active;
  const outsideScope = layout.panels.filter(panel => !fitsSnapshotAudience(audience, panel.id));
  return <>
    <div className="layout-controls">
      <label>{t("layout.list")}<select value={layout.id} onChange={e => { selectLayout(doc.layouts[e.currentTarget.selectedIndex]); }}>
        {doc.layouts.map(l => <option key={l.id} value={l.id}>{l.id === doc.active ? t("layout.active", { name: l.name }) : l.name}</option>)}
      </select></label>
      <button className="btn" disabled={active} onClick={() => { edit({ ...doc, active: layout.id }); }}>{t("layout.activate")}</button>
      <button className="btn" disabled={active} onClick={() => {
        const layouts = doc.layouts.filter(l => l !== layout);
        edit({ ...doc, layouts });
        selectLayout(layouts.find(l => l.id === doc.active) ?? layouts[0]);
      }}>{t("layout.delete")}</button>
      <label>{t("layout.preset")}<select value={preset} onChange={e => { choose(presetIds[e.currentTarget.selectedIndex]); }}>
        {presetIds.map(p => <option key={p} value={p}>{t(`layout.${p}`)}</option>)}
      </select></label>
      <button className="btn" onClick={() => { replace({ ...layout, preset, panels: presets[preset] }); reset(n => n + 1); }}>{t("layout.reset")}</button>
    </div>
    <div className="layout-controls">
      <label>{t("layout.name")}<input ref={name} autoComplete="off" aria-invalid={badName} onChange={() => { warn(false); }} /></label>
      {(["create", "duplicate", "rename"] as const).map(action => <button className="btn" key={action}
        disabled={action !== "rename" && doc.layouts.length >= 32} onClick={() => { label(action); }}>{t(`layout.${action}`)}</button>)}
    </div>
    {badName && <p role="alert">{t("layout.badName")}</p>}
    <div role="status">{outsideScope.length > 0 && <p>
      {t("layout.outsideScope", { audience: t(`display.${audience}`), panels: outsideScope.map(p => t(`layout.${p.id}`)).join(", ") })}
      {outsideScope.length === layout.panels.length && <> {t("layout.noMatch")}</>}
    </p>}</div>
    <LayoutGrid key={layout.id + "/" + String(resets)} rows={layout.panels} change={panels => { replace({ ...layout, panels }); }} />
  </>;
}

export function LayoutEditor({ display, close }: { display: Display; close: (unconfirmed: boolean) => void }) {
  const { t } = useI18n();
  const [data, setData] = useState<WallLayoutResponse>();
  const [pending, wait] = useState(false);
  const [notice, report] = useState<TextKey>();
  const [request, setRequest] = useState<RequestId>();
  const otp = useRef<HTMLInputElement>(null);
  const unconfirmed = useRef(false);
  const session = useRef(new AbortController());
  const { displayId, current, expires } = display;
  useEffect(() => {
    const scope = new AbortController();
    session.current = scope;
    otp.current?.focus();
    function clear() {
      scope.abort();
      close(unconfirmed.current);
    }
    const hidden = () => { if (document.hidden) clear(); };
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (event.key === "Escape") { clear(); return; }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.key.toLowerCase() !== "p") return;
      if (event.target instanceof window.HTMLElement && event.target.closest("input,select,textarea,[contenteditable]")) return;
      clear();
    };
    let checking = false;
    const timer = window.setInterval(() => {
      if (checking) { clear(); return; }
      checking = true;
      void readDisplays(scope.signal).then(directory => {
        checking = false;
        if (!scope.signal.aborted && !directory?.displays.some(d => d.displayId === displayId &&
          d.status === "active" && d.current === current && d.expires === expires)) clear();
      });
    }, 15000);
    let expiry: number | undefined;
    function checkExpiry() {
      if (expires === null) return;
      const remaining = expires - Date.now();
      if (remaining <= 0) clear();
      else expiry = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
    }
    checkExpiry();
    window.addEventListener("pagehide", clear);
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      scope.abort();
      window.clearInterval(timer);
      window.clearTimeout(expiry);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [displayId, current, expires, close]);

  const blocked = notice === "layout.upgrade";
  function submit() {
    const { signal } = session.current;
    if (signal.aborted || pending || !otp.current || blocked) return;
    const value = otp.current.value;
    otp.current.value = "";
    if (request) unconfirmed.current = true;
    wait(true);
    void requestLayouts(data && request
      ? { op: "save", displayId, document: data.document, requestId: request }
      : { op: "read", displayId }, value, signal).then(result => {
      if (signal.aborted) return;
      unconfirmed.current = !!request && (result.state === "retry" || result.state === "upgrade");
      wait(false);
      if (result.state === "ok") {
        setData(result.data);
        setRequest(undefined);
        report(data ? "layout.saved" : undefined);
      } else {
        if (result.state !== "retry" && result.state !== "invalid") {
          setData(undefined);
          setRequest(undefined);
        }
        report(`layout.${result.state}`);
      }
    });
  }
  return <div className="layout-editor">
    <h3>{t("layout.edit")} · {display.name} · {displayId}</h3>
    {data && <fieldset disabled={pending}>
      <legend>{t("layout.preview")}</legend>
      <p>{t("layout.policy")}</p>
      <Collection key={data.document.revision} audience={current} data={data} edit={next => {
        setData({ ...data, document: next });
        setRequest(newRequestId());
        report(undefined);
      }} />
    </fieldset>}
    {pending && request ? <p role="status">{t("layout.saving")}</p> : notice && <p role={notice === "layout.saved" ? "status" : "alert"}>{t(notice)}</p>}
    <form className="layout-controls" autoComplete="off" onSubmit={e => { e.preventDefault(); submit(); }}>
      {!blocked && (!data || request) && <>
        <label>{t("display.otp")}<input ref={otp} type="password" autoComplete="off" required pattern="[0-9]{6}"
          inputMode="numeric" disabled={pending} /></label>
        <button className="btn pri" disabled={pending}>{t(data ? "layout.save" : "layout.read")}</button>
      </>}
      <button type="button" className="btn" disabled={pending && !!request}
        onClick={() => { close(unconfirmed.current); }}>{t(request && notice !== "layout.retry" ? "layout.discard" : "layout.close")}</button>
    </form>
  </div>;
}
