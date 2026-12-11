import { useEffect, useState } from "react";
import type { DeskClient, Result } from "@desk/client";
import { safeHref } from "@desk/safe-link";
import type { DeskView, MyDayRead } from "@desk/types";
import { pathTo } from "../everything/moves";
import { EverythingView } from "../everything/view";
import { useI18n } from "../i18n";
import { useWallFragment } from "./item-link";

interface Props { client: DeskClient; view: "task" | "meeting" }

export function WallDetail(props: Props) {
  const fragment = useWallFragment();
  return <main className="wrap">
    <Detail key={fragment} {...props} params={new URLSearchParams(fragment)} />
  </main>;
}

function Detail({ view, client, params }: Props & { params: URLSearchParams }) {
  const { t, date, time } = useI18n();
  const [result, setResult] = useState<Result<MyDayRead> | Result<DeskView> | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const read = view === "task" ? client.myDay(controller.signal) : client.desk(controller.signal);
    void read.then(answer => { if (!controller.signal.aborted) setResult(answer); });
    return () => { controller.abort(); };
  }, [client, view, attempt]);

  if (!result) return <p role="status">{t("settings.loading")}</p>;
  if (!result.ok) return <>
    <p role="alert">{t(view === "task" ? "wall.now.offline" : "wall.next.unavailable")}</p>
    <button className="btn" type="button" onClick={() => { setResult(null); retry(n => n + 1); }}>{t("everything.reload")}</button>
  </>;
  const id = params.get("key");
  const data = result.data;
  if ("outline" in data) {
    if (!id || !pathTo(data.outline, id)) return <p role="status">{t("wall.task.gone")}</p>;
    return <EverythingView client={client} initialDay={data} openRow={{ id, request: 1 }} />;
  }
  const event = [...data.today, ...(data.ahead ?? [])].find(entry =>
    entry.kind === "meeting" && entry.key === id && String(entry.at) === params.get("at"));
  if (!event) return <p role="status">{t("wall.meeting.gone")}</p>;
  const start = new Date(event.at);
  const end = event.end ? new Date(event.end) : null;
  const link = safeHref(event.url);
  return <article className="wall-meeting">
    <h1>{event.title}</h1>
    <p>{date(start)} · {end ? t("meeting.span", { from: time(start), to: time(end) }) : time(start)}</p>
    {event.note && <p className="wall-meeting-note">{event.note}</p>}
    {link && <a className="btn pri" href={link} target="_blank" rel="noreferrer">{t("wall.meeting.open")}</a>}
  </article>;
}
