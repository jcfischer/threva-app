import { useEffect, useMemo, useRef, useState } from "react";
import type { DeskClient } from "@desk/client";
import { validWeekRevision, type WeekPreview } from "@desk/week-preview";
import type { DeskState } from "../queue/use-desk";
import { useI18n } from "../i18n";
import { PreviewItems, previewLeaves } from "./preview-items";

interface Request {
  key: string;
  controller: AbortController;
  data?: WeekPreview;
}

export function Preview({ client, state, refresh }: { client: DeskClient; state: DeskState; refresh: () => void }) {
  const { t } = useI18n();
  const { outline, view } = state;
  const revision = view?.weekRevision;
  const ready = !state.error && validWeekRevision(revision) && outline && view?.timeZone;
  const key = ready ? JSON.stringify([revision, outline.date, outline.revision, view.timeZone]) : "";
  const trigger = useRef<HTMLButtonElement>(null);
  const [request, setRequest] = useState<Request>();
  const [warning, setWarning] = useState<"week.stale" | "week.failed">();
  const data = request?.data;
  const leaves = useMemo(() => data && outline && previewLeaves(data, outline), [data, outline]);
  const stale = request && (request.key !== key || (data && (!leaves || data.outlineRevision !== outline?.revision ||
    data.startDate !== outline.date || data.timeZone !== view?.timeZone)));

  useEffect(() => {
    if (!request) return;
    if (stale) {
      request.controller.abort();
      setRequest(undefined);
      setWarning("week.stale");
      return;
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        request?.controller.abort();
        setRequest(undefined);
        trigger.current?.focus();
      }
    }
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("keydown", escape); };
  }, [request, stale]);
  const controller = request?.controller;
  useEffect(() => () => { controller?.abort(); }, [controller]);

  async function open() {
    if (!ready || request) return;
    const next = { key, controller: new AbortController() };
    setRequest(next);
    setWarning(undefined);
    const result = await client.weekPreview(revision, next.controller.signal);
    if (next.controller.signal.aborted) return;
    if (result.ok) setRequest({ ...next, data: result.data });
    else {
      setRequest(undefined);
      setWarning(result.status === 409 ? "week.stale" : "week.failed");
      if (result.status === 409) refresh();
    }
  }
  return <>
    <button type="button" className="btn" ref={trigger} disabled={!ready} aria-disabled={!!request} aria-expanded={!!request} onClick={() => { void open(); }}>{t("week.preview")}</button>
    {warning && <p role="alert">{t(warning)}</p>}
    {request && !stale && <section className="week-preview card" aria-label={t("week.title")}>
      <div className="row">
        <strong>{t("week.title")} · {view?.timeZone}</strong>
        <button type="button" className="btn" onClick={() => {
          request.controller.abort();
          setRequest(undefined);
          trigger.current?.focus();
        }}>{t("time.cancel")}</button>
      </div>
      {data && leaves ? <PreviewItems data={data} leaves={leaves} /> : <p role="status">{t("week.loadingPreview")}</p>}
    </section>}
  </>;
}
