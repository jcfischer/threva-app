import { useSyncExternalStore } from "react";
import type { DeskClient } from "@desk/client";
import type { Startup } from "@desk/startup";
import { QueueContext } from "../cards/act";
import { useI18n } from "../i18n";
import { EntryCard } from "../queue/queue-view";
import { useDesk } from "../queue/use-desk";
import { attentionEntries } from "./attention";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => { window.removeEventListener("hashchange", onChange); };
}

function currentKey() {
  return new URLSearchParams(window.location.hash.slice(1)).get("key");
}

interface Props { client: DeskClient; startup: Startup }

export function AttentionItem(props: Props) {
  const entryKey = useSyncExternalStore(subscribe, currentKey);
  return <SelectedCard key={entryKey} {...props} entryKey={entryKey} />;
}

function SelectedCard({ client, startup, entryKey }: Props & {
  entryKey: string | null;
}) {
  const { t } = useI18n();
  const { view, studio, refresh, error } = useDesk(client, startup);
  const entry = view && attentionEntries(view, studio, Date.now()).find(candidate => candidate.k === entryKey);
  const unavailable = error !== null || (entryKey?.startsWith("t:") && view && !studio);
  return <main className="wrap">
    <h1>{t("wall.panel.needs")}</h1>
    {unavailable && <p role="alert">{t("wall.attention.unavailable")}</p>}
    {unavailable && !entry ? null : !view ? <p role="status">{t("queue.loading")}</p>
      : !entry ? <p role="status">{t("wall.attention.gone")}</p>
      : <QueueContext.Provider value={{ client, refresh, myDayDate: view.myDay?.date, assistantName: view.assistantName }}>
        <section className="cards">
          <EntryCard entry={entry} onDismissMeeting={() => undefined} />
        </section>
      </QueueContext.Provider>}
  </main>;
}
