import type { AreaShare } from "@desk/types";
import { useI18n } from "./i18n";

export function BalanceShares({ areas }: { areas: readonly AreaShare[] }) {
  const { t, locale, number } = useI18n();
  const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return <section>
    <h3>{t("planning.areas")}</h3>
    {!areas.length && <p>{t("planning.noArea")}</p>}
    {areas.map(area => {
      const actual = `${t("planning.actual")} ${pct.format(area.actualShare)}`;
      const target = `${t("planning.target")} ${pct.format(area.targetShare)}`;
      const label = `${area.areaTitle} · ${actual} · ${target}`;
      return <div className="plan-share" data-balance-area={area.areaId} key={area.areaId}>
        <strong>{area.areaTitle}</strong>
        <div className="balbar" role="meter" aria-label={area.areaTitle} aria-valuenow={area.actualShare} aria-valuemin={0} aria-valuemax={1} aria-valuetext={actual} title={label}>
          <i style={{ width: `${Math.round(area.actualShare * 1000) / 10}%` }} />
          <b style={{ left: `${Math.round(area.targetShare * 1000) / 10}%` }} title={target} />
        </div>
        <span>{actual} · {target}</span>
        <span>{t("planning.completions")} {number(area.completions)}</span>
      </div>;
    })}
  </section>;
}
