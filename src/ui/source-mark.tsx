import { safeHref } from "@desk/safe-link";
import type { OutlineRow } from "@desk/types";
import { useI18n } from "./i18n";

export type External = Pick<NonNullable<OutlineRow["external"]>, "source" | "url">;

const NAMES = new Map([["tana", "Tana"], ["tana-todos", "Tana"]]);

export const sourceName = (external: External): string => NAMES.get(external.source) ?? external.source.charAt(0).toUpperCase() + external.source.slice(1);

export function SourceMark({ external }: { external: External | undefined }) {
  if (!external?.source) return null;
  return <span className="pill calm source-mark">{sourceName(external)}</span>;
}

export function SourceLink({ external, className = "source-link" }: { external: External | undefined; className?: string }) {
  const { t } = useI18n();
  const href = safeHref(external?.url);
  if (!external || !href) return null;
  return <a className={className} href={href} target="_blank" rel="noreferrer">{external.source ? t("source.open", { source: sourceName(external) }) : t("source.openUnnamed")}</a>;
}
