import type { SavedDraft } from "@desk/conversation-actions";
import { useI18n } from "../i18n";

export function DraftPreview({ result }: { result: SavedDraft }) {
  const { t } = useI18n();
  const { view, fields } = result;
  const values = view?.draft?.fields;
  const withheld = view?.withheld;
  if (!Array.isArray(fields) || !values || !Array.isArray(withheld) || !withheld.every(p => typeof p === "string")) {
    return <p role="status">{t("exchange.withheld")}</p>;
  }
  const rows = fields.flatMap(field => {
    if (typeof field?.pointer !== "string" || !field.pointer.startsWith("/") || typeof field.label !== "string") return [];
    const value = values[field.pointer];
    if (value?.presence !== "present" || value.value == null ||
        withheld.some(p => p === field.pointer || p.startsWith(field.pointer + "/") || field.pointer.startsWith(p + "/"))) return [];
    const text = typeof value.value === "string" ? value.value : JSON.stringify(value.value, null, 2);
    return [<div key={field.pointer}><dt>{field.label}</dt><dd>{text}</dd></div>];
  });
  return <section className="exchange-preview" aria-label={t("exchange.contents")}>
    <strong>{t("exchange.contents")}</strong>
    {withheld.length > 0 && <p>{t("exchange.withheld")}</p>}
    {view.outdated?.length ? <p>{t("exchange.outdated")}</p> : null}
    {view.status === "needs-input" && <p>{t("exchange.incomplete")}</p>}
    {rows.length ? <dl>{rows}</dl> : <p>{t("exchange.empty")}</p>}
  </section>;
}
