import { useWallFragment } from "./item-link";
import type { DeskClient } from "@desk/client";
import type { Startup } from "@desk/startup";
import { QueueContext } from "../cards/act";
import { useI18n } from "../i18n";
import { EntryCard } from "../queue/queue-view";
import { useDesk } from "../queue/use-desk";
import { buildQueue, developmentEntries, EMPTY_SESSION } from "../queue/order";

interface Props { client: DeskClient; startup: Startup }

export function AttentionItem(props: Props) {
  const entryKey = new URLSearchParams(useWallFragment()).get("key");
  return <SelectedCard key={entryKey} {...props} entryKey={entryKey} />;
}

function SelectedCard({ client, startup, entryKey }: Props & {
  entryKey: string | null;
}) {
  const { t } = useI18n();
  const { view, studio, refresh, error } = useDesk(client, startup);
  const entry = view && [...buildQueue(view, studio, EMPTY_SESSION, Date.now()), ...developmentEntries(view)].find(candidate =>
    candidate.k === entryKey && (candidate.type === "agent" || candidate.type === "handoff" || candidate.type === "thread"));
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
