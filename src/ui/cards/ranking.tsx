import { useEffect, useRef, useState } from "react";
import type { DeskCorrectionMode, DeskItem } from "@desk/types";
import type { TextKey } from "../i18n/catalog";
import { useDeskAct } from "../act/use-act";
import { useI18n } from "../i18n";
import { useQueue } from "./act";
import { ErrorLine } from "./parts";

export const RANKING_KEYS: Record<DeskCorrectionMode, { label: TextKey; line: TextKey }> = {
  less: { label: "ranking.less", line: "ranking.line.less" },
  always: { label: "ranking.always", line: "ranking.line.always" },
};

const MODES = Object.keys(RANKING_KEYS) as DeskCorrectionMode[];

export const offersRanking = (item: DeskItem): boolean => item.kind !== "mail" && !item.readOnly;

export function RankingMenu({ item, onMessage }: { item: DeskItem; onMessage: (text: string) => void }) {
  const { t } = useI18n();
  const { client, refresh } = useQueue();
  const { busy, error, act, isInFlight } = useDeskAct(refresh);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
    };
    const onPointer = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node | null)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);
  if (!offersRanking(item)) return null;

  async function pick(mode: DeskCorrectionMode | null) {
    setOpen(false);
    if (isInFlight()) return;
    const { kind, source } = item;
    const result = await act({ ranking: { kind, source, mode } }, () => (mode ? client.ranking.correct(kind, source, mode) : client.ranking.undo(kind, source)));
    if (result.ok && result.data.message) onMessage(result.data.message);
  }

  return (
    <div className="ranking-menu row" ref={root}>
      <button type="button" className="btn quiet" aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => { setOpen(value => !value); }}>
        {t("ranking.menu")}
      </button>
      {open && (
        <div className="ranking-menu-list" role="menu" aria-label={t("ranking.menu")}>
          {MODES.filter((mode) => mode !== item.correction).map((mode) => (
            <button key={mode} type="button" role="menuitem" onClick={() => void pick(mode)}>{t(RANKING_KEYS[mode].label)}</button>
          ))}
          {item.correction && <button type="button" role="menuitem" onClick={() => void pick(null)}>{t("ranking.reset")}</button>}
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}
