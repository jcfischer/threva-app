import { useEffect, useState } from "react";
import type { DeskView } from "@desk/types";
import { isFrame, type Frame } from "@desk/attention";
import { newRequestId, type DeskClient, type RequestId } from "@desk/client";
import { useI18n, type TextKey } from "../i18n";
import { focusRequest } from "./focus";

function FrameDetails({ frame, desk }: { frame: Frame; desk?: DeskView | null }) {
  const { t, locale } = useI18n();
  const end = new Intl.DateTimeFormat(locale, { timeZone: frame.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(frame.until);
  const titles = new Map(desk?.items.map(item => [item.key, item.title]));
  return <>
    <strong>{t(frame.phase === "work" ? "focus.work" : "focus.personal", { end, zone: frame.timeZone })}</strong>
    {frame.commitments.length > 0 && <p>{t("focus.commitments")} {frame.commitments.join(" · ")}</p>}
    {frame.shares.length > 0 && <p>{t("focus.shares")} {frame.shares.map(row => row.title + " " + String(row.weight)).join(" · ")}</p>}
    {frame.gaps.length > 0 && <p>{t("focus.gaps")} {frame.gaps.join(" · ")}</p>}
    {frame.held.length > 0 && <details><summary>{t("focus.held", { count: frame.held.length })}</summary>
      <ul>{frame.held.map(row => <li key={row.key}>{titles.get(row.key) ?? row.key} · {t(row.reason === "work" ? "focus.workReason" : "focus.personalReason")}</li>)}</ul>
    </details>}
  </>;
}

export function ActiveFocus({ desk, refresh }: { desk?: DeskView | null; refresh: () => void }) {
  const frame = desk?.attention;
  const until = isFrame(frame) ? frame.until : undefined;
  const [expired, setExpired] = useState<number>();
  useEffect(() => {
    if (!until || until <= Date.now()) return;
    const timer = setTimeout(() => { setExpired(until); refresh(); }, until - Date.now());
    return () => { clearTimeout(timer); };
  }, [until, refresh]);
  if (!until || until <= Date.now() || expired === until || !frame) return null;
  return <div className="card"><FrameDetails frame={frame} desk={desk} /></div>;
}

interface Preview { frame: Frame; version: string; requestId: RequestId }

export function useFocus(client: DeskClient, desk: DeskView | null | undefined, text: string, close: () => void, refresh: () => void) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TextKey>();
  const reset = () => { setError(undefined); setPreview(undefined); };
  const submit = async (confirm: boolean) => {
    if (busy || confirm !== !!preview) return;
    const request = preview
      ? { phase: preview.frame.phase, until: preview.frame.until, version: preview.version }
      : focusRequest(text, Date.now(), desk?.timeZone);
    if (!request) { setError("focus.clarify"); return; }
    if (preview && (request.until <= Date.now() || preview.frame.timeZone !== desk?.timeZone)) {
      setPreview(undefined); setError("focus.stale"); return;
    }
    setError(undefined);
    setBusy(true);
    const result = await client.attention(request, preview?.requestId ?? newRequestId());
    setBusy(false);
    if (!result.ok) {
      if (result.status === 409 || result.status === 403 || result.status === 400) setPreview(undefined);
      if (result.status === 409) refresh();
      setError(result.status === 409 ? "focus.stale" : result.status === 403 ? "focus.denied" : result.status === 400 ? "focus.clarify" : "focus.failed");
      return;
    }
    if (confirm) { reset(); close(); refresh(); }
    else setPreview({ frame: result.data.frame, version: result.data.version, requestId: newRequestId() });
  };
  return {
    busy, reset, enter: () => { void submit(false); },
    panel: <div className="card">
      {preview && <FrameDetails frame={preview.frame} desk={desk} />}
      {error && <span role="alert">{t(error)}</span>}
      <div className="row">
        <button type="button" className="btn pri" disabled={busy} onClick={() => { void submit(!!preview); }}>{t(preview ? "focus.confirm" : "focus.preview")}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => { reset(); close(); }}>{t("time.cancel")}</button>
      </div>
    </div>,
  };
}
