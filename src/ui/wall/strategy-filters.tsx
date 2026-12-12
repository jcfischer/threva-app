import type { WallSelection } from "@desk/wall";
import { useI18n } from "../i18n";

const choices = {
  view: ["portfolio", "current", "exceptions"],
  horizon: ["now", "today", "this-week", "next-30-days"],
  comparison: ["baseline", "previous-week", "previous-month"],
  severity: ["all", "critical", "warning", "attention", "informational"],
} as const satisfies { [K in keyof Required<WallSelection>]: readonly (WallSelection[K] | "all")[] };

interface Filters {
  selection: WallSelection;
  onSelect: (next: WallSelection) => void;
}

export function StrategyFilters({ selection, onSelect }: Filters) {
  const { t } = useI18n();
  function field(key: keyof WallSelection) {
    const options = choices[key];
    return <label key={key}>{t(`wall.strategy.${key}`)}
      <select value={selection[key] ?? (key === "horizon" ? "today" : options[0])} onChange={event => {
        const value = options.find(option => option === event.currentTarget.value);
        if (!value) return;
        const next = { ...selection };
        if (key === "view") {
          delete next.horizon;
          delete next.severity;
        }
        if (value === "all") delete next.severity;
        else Object.assign(next, { [key]: value });
        onSelect(next);
      }}>
        {options.map(option => <option key={option} value={option}>{t(`wall.strategy.${option}`)}</option>)}
      </select>
    </label>;
  }
  return <div className="strategy-filters">
    {field("view")}
    {selection.view === "current" && field("horizon")}
    {selection.view === "exceptions" && field("severity")}
    {field("comparison")}
  </div>;
}
