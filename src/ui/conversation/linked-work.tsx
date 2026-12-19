import type { ConversationDetail } from "@desk/types";
import { safeHref } from "@desk/safe-link";
import { useI18n } from "../i18n";

export function LinkedWork({ sources }: Pick<ConversationDetail, "sources">) {
  const { t } = useI18n();
  if (!Array.isArray(sources) || !sources.length) return null;
  return <aside className="conversation-linked" aria-label={t("conversation.linked")}>
    <h3>{t("conversation.linked")}</h3>
    <ul className="plain">
      {sources.map((source: ConversationDetail["sources"][number] | null, index) => {
        if (source?.state !== "available" || typeof source.title !== "string" || !source.title.trim()) {
          return <li key={index} className="faint">{t("conversation.sourceUnavailable")}</li>;
        }
        const href = typeof source.url === "string" && safeHref(source.url);
        return <li key={index}>
          {href ? <a href={href} target="_blank" rel="noopener noreferrer">{source.title}</a> : <strong>{source.title}</strong>}
          {typeof source.context === "string" && source.context.trim() && <p>{source.context}</p>}
        </li>;
      })}
    </ul>
  </aside>;
}
