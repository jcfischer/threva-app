import type { WallSnapshot } from "@desk/wall";
import { useI18n } from "../i18n";

type Strategy = NonNullable<WallSnapshot["strategy"]>;
type Reading = Strategy["measurements"][number];
type RecordRow = Strategy["records"][number];
const kinds = { missions: "mission", goals: "goal", projects: "project" } as const;
export type StrategyId = keyof typeof kinds | "exceptions";

export function isStrategyPanel(id: WallSnapshot["panels"][number]["id"]): id is StrategyId {
  return id === "exceptions" || Object.hasOwn(kinds, id);
}

function Stamp({ at, zone }: { at: string; zone: string }) {
  const { locale } = useI18n();
  const options: Intl.DateTimeFormatOptions = at.includes("T")
    ? { timeZone: zone, year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }
    : { timeZone: "UTC", dateStyle: "medium" };
  return <time dateTime={at}>{new Date(at).toLocaleString(locale, options)}</time>;
}

type Rule = Strategy["rules"][number];

function Measurement({ reading, zone, rule }: { reading: Reading; zone: string; rule?: Rule }) {
  const { t, locale } = useI18n();
  if ("masked" in reading) return <p>{t("wall.strategy.masked")}</p>;
  const value = (n: number, unit: string, signed = false) =>
    n.toLocaleString(locale, { maximumSignificantDigits: 17, signDisplay: signed ? "exceptZero" : "auto" }) + " " + unit;
  return <div className="strategy-reading">
    <p><strong>{reading.source}</strong> · <span className={reading.state === "fresh" ? undefined : "strategy-alert"}>
      {t(`wall.strategy.${reading.state}`)}
      {reading.state === "never-measured" && reading.available === false && <> · {t("wall.strategy.unavailable")}</>}
    </span> · {t(`wall.strategy.${reading.direction}`)}</p>
    {"last" in reading && <p>{t("wall.strategy.last")} <b>{value(reading.last.value, reading.last.unit)}</b> · <Stamp at={reading.last.at} zone={zone} /></p>}
    {reading.state === "fresh" && <>
      <p><b>{value(reading.value, reading.unit)}</b> · <Stamp at={reading.at} zone={zone} /></p>
      <p className={reading.trend === "worsening" ? "strategy-alert" : undefined}>
        {t(`wall.strategy.${reading.trend}`)} {"delta" in reading && value(reading.delta, reading.unit, true)}
      </p>
      {"baseline" in reading && <p>
        {t(`wall.strategy.${reading.baseline.period}`)} {value(reading.baseline.value, reading.baseline.unit)} · <Stamp at={reading.baseline.at} zone={zone} />
      </p>}
      {rule && <details>
        <summary>{t("wall.strategy.approvedRule")} · {t(`wall.strategy.${rule.signal}`)} · {rule.condition}</summary>
        <p>{t("wall.strategy.limits", {
          threshold: value(rule.threshold, rule.unit), tolerance: value(rule.tolerance, rule.unit), hours: rule.graceHours,
        })}</p>
      </details>}
      {reading.discrepancy && <strong className="strategy-alert">{t("wall.strategy.assessment-disagreement")}</strong>}
    </>}
  </div>;
}

function Objective({ row, strategy, readings, rules }: {
  row: RecordRow;
  strategy: Strategy;
  readings?: Reading[];
  rules: ReadonlyMap<string, Rule>;
}) {
  const { t } = useI18n();
  return <article className="strategy-record">
    <h3>{row.title}</h3>
    <p>{t(`wall.strategy.${row.lifecycle}`)} · {t("wall.strategy.assessment")} <b>{t(`wall.strategy.${row.assessment}`)}</b>
      {row.assessedAt && <> · <Stamp at={row.assessedAt} zone={strategy.timeZone} /></>}
    </p>
    {(row.nextReview !== undefined || row.overdue) && <p className={row.overdue ? "strategy-alert" : undefined}>
      {t(row.overdue ? "wall.strategy.overdue-review" : "wall.strategy.next")}
      {row.nextReview && <> <Stamp at={row.nextReview} zone={strategy.timeZone} /></>} · {t(`wall.strategy.${row.cadence}`)}
    </p>}
    {row.lastReview && <p>{t("wall.strategy.lastReview")} <Stamp at={row.lastReview} zone={strategy.timeZone} /></p>}
    {readings?.map(reading => <Measurement key={reading.id} reading={reading} zone={strategy.timeZone}
      rule={"ruleId" in reading && reading.ruleId ? rules.get(reading.ruleId) : undefined} />)}
  </article>;
}

function Exceptions({ strategy }: { strategy: Strategy }) {
  const { t } = useI18n();
  const records = new Map(strategy.records.map(row => [row.id, row.title]));
  const work = new Map(strategy.work.map(row => [row.kind + "/" + row.id, row.title]));
  const metrics = new Map(strategy.measurements.map(row => [row.id, row]));
  const rules = new Map(strategy.rules.map(row => [row.id, row.condition]));
  if (!strategy.exceptions.length) return <p>{t("wall.strategy.empty")}</p>;
  return <ul className="strategy-exceptions">
    {strategy.exceptions.map((row, index) => {
      const metric = row.measurement && metrics.get(row.measurement);
      return <li key={index} data-level={row.severity}>
        <strong>{t(`wall.strategy.${row.severity}`)}</strong> · {t(`wall.strategy.${row.reason}`)}
        <p>{row.record && records.get(row.record)}
          {row.source && t(`wall.strategy.${row.source}`)}
          {row.work && work.get(row.work.kind + "/" + row.work.id)}
          {metric && !("masked" in metric) && <> · {metric.source}</>}
          {row.ruleId && <> · {rules.get(row.ruleId)}</>}
        </p>
      </li>;
    })}
  </ul>;
}

function Records({ id, strategy }: { id: keyof typeof kinds; strategy: Strategy }) {
  const { t } = useI18n();
  const rows = strategy.records.filter(row => row.kind === kinds[id]);
  const readings = id === "goals" ? Map.groupBy(strategy.measurements, reading => reading.goal) : undefined;
  const rules = new Map(id === "goals" ? strategy.rules.map(rule => [rule.id, rule]) : []);
  const projects = new Map(rows.map(row => [row.id, row.title]));
  const work = id === "projects" && strategy.view === "current" ? strategy.work : [];
  return <>
    {!rows.length && !work.length && strategy.coverage[id] === "ready" && <p>{t(`wall.strategy.empty.${id}`)}</p>}
    {rows.map(row => <Objective key={row.id} row={row} strategy={strategy} readings={readings?.get(row.id)} rules={rules} />)}
    {work.length > 0 && <div className="strategy-record">
      <h3>{t("wall.strategy.work")}</h3>
      {work.map(row => <p key={row.kind + "/" + row.id}>
        {t(`wall.strategy.${row.kind}`)} · <b>{row.title}</b> · {row.projects.length
          ? row.projects.map(project => projects.get(project)).join(" · ") : t("wall.strategy.unassigned")}
      </p>)}
    </div>}
  </>;
}

export function StrategyPanel({ id, strategy }: { id: StrategyId; strategy: WallSnapshot["strategy"] }) {
  const { t } = useI18n();
  const title = t(`wall.strategy.${id}`);
  const unavailable = !strategy || (id !== "exceptions" && strategy.coverage[id] === "unavailable");
  const readings = id === "goals" && strategy?.coverage.measurements;
  return <section className="wall-panel strategy-panel" aria-label={title}>
    <div className="strategy-heading">
      <h2>{title}</h2>
      {unavailable && <span>{t("wall.strategy.unavailable")}</span>}
      {readings && readings !== "ready" && <span>{t(readings === "partial" ? "wall.strategy.partial" : "wall.strategy.missing")}</span>}
    </div>
    {strategy && <div className="strategy-list" tabIndex={0} role="region" aria-label={title}>
      {id === "exceptions" ? <Exceptions strategy={strategy} /> : <Records id={id} strategy={strategy} />}
    </div>}
  </section>;
}
