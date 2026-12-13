import { useId, useState } from "react";
import type { PlanAllocation, PlanPeriod, PortfolioPlan } from "@the-metafactory/cortex/desk-api";
import type { HierarchyData } from "@desk/portfolio";
import type { PlanningView } from "@desk/planning";
import { useI18n } from "../i18n";

export const dimensions = ["humanMinutes", "agentMinutes", "costMinor", "attentionMinutes"] as const;
export const measures = [...dimensions, "outcomes"] as const;
const horizons = ["mission", "annual", "quarterly", "weekly", "daily", "live"] as const;
type Interval = PlanPeriod["protected"][number];
type Projects = HierarchyData["projects"];
interface Props {
  projects: Projects;
  balance: PlanningView["balance"];
  initial: PortfolioPlan;
  preview: (plan: PortfolioPlan) => void;
}

export function localInput(ms: number) {
  if (!Number.isFinite(ms)) return "";
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0, 23);
}

function allocate(projectId: string, targetBps: number): PlanAllocation {
  const empty = () => ({ soft: 0, hard: 0 });
  return { projectId, areaId: null, measure: "humanMinutes", targetBps, driftBps: 500,
    limits: { humanMinutes: empty(), agentMinutes: empty(), costMinor: empty(), attentionMinutes: empty() } };
}

export function weeklyDraft(project: string): PortfolioPlan {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  const startAt = date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  const endAt = date.setDate(date.getDate() + 7);
  return { version: 1, policyId: crypto.randomUUID(), currency: "", periods: [{
    id: crypto.randomUUID(), parent: null, horizon: "weekly", startAt, endAt, reviewAt: endAt,
    protected: [], allocations: [allocate(project, 10000)],
  }] };
}

function Times({ range, set }: { range: Interval; set: (key: keyof Interval, at: number) => void }) {
  const { t } = useI18n();
  return <>{(["startAt", "endAt"] as const).map(key => <label key={key}>{t(`planning.${key}`)}
    <input required type="datetime-local" step="any" value={localInput(range[key])} onChange={event => { set(key, Date.parse(event.target.value)); }} />
  </label>)}</>;
}

function count(value: number) {
  return Number.isFinite(value) ? value : "";
}

function Percentage({ basis, target, set }: { basis: number; target: boolean; set: (next: number) => void }) {
  const { t } = useI18n();
  const id = useId();
  const invalid = !Number.isInteger(basis) || basis < 0 || basis > 10000;
  return <div>
    <label>{t(target ? "planning.targetPct" : "planning.tolerance")}
      <input type="number" min="0" max="100" required step="0.01" value={count(basis / 100)}
        aria-invalid={invalid} aria-describedby={invalid ? id : undefined} onChange={event => {
          const value = event.target.valueAsNumber;
          const rounded = Math.round(value * 100);
          set(rounded / 100 === value ? rounded : value * 100);
        }} />
    </label>
    {invalid && <small role="alert" id={id}>{t("planning.percentageError")}</small>}
  </div>;
}

function Allocation({ row, projects, balance, edit }: Pick<Props, "projects" | "balance"> &
  { row: PlanAllocation; edit: (fn: (next: PlanAllocation) => void) => void }) {
  const { t } = useI18n();
  return <>
    <div className="plan-grid">
      <label>{t("planning.project")}<select required value={row.projectId} onChange={e => { edit(next => { next.projectId = e.target.value; }); }}>
        {!projects.some(p => p.id === row.projectId) && <option value={row.projectId} disabled>{row.projectId} · {t("portfolio.unavailable")}</option>}
        {projects.map(p => <option key={p.id} value={p.id}>{p.title} · {p.id}</option>)}
      </select></label>
      <label>{t("planning.area")}<select value={row.areaId ?? ""} onChange={e => { edit(next => { next.areaId = e.target.value || null; }); }}>
        <option value="">{t("planning.none")}</option>
        {row.areaId && !balance?.some(area => area.areaId === row.areaId) &&
          <option value={row.areaId} disabled>{row.areaId} · {t("portfolio.unavailable")}</option>}
        {balance?.map(area => <option key={area.areaId} value={area.areaId}>{area.areaTitle}</option>)}
      </select></label>
      <label>{t("planning.measure")}<select value={row.measure} onChange={e => { edit(next => { next.measure = measures[e.target.selectedIndex]; }); }}>
        {measures.map(key => <option key={key} value={key}>{t(`planning.${key}`)}</option>)}
      </select></label>
      {(["targetBps", "driftBps"] as const).map(key => <Percentage key={key} basis={row[key]} target={key === "targetBps"}
        set={value => { edit(next => { next[key] = value; }); }} />)}
    </div>
    <p>{t("planning.measureHint")}</p>
    <h5>{t("planning.limits")}</h5>
    {dimensions.map(key => <div className="plan-limits" key={key}>
      <span>{t(`planning.${key}`)}</span>
      {(["soft", "hard"] as const).map(kind => <label key={kind}>{t(`planning.${kind}`)}
        <input type="number" required min={kind === "hard" ? count(row.limits[key].soft) : 0}
          max="4503599627370495" value={count(row.limits[key][kind])}
          onChange={e => { edit(next => { next.limits[key][kind] = e.target.valueAsNumber; }); }} />
      </label>)}
    </div>)}
  </>;
}

export function PeriodTree({ plan, render }: { plan: PortfolioPlan; render: (item: PlanPeriod) => React.ReactNode }) {
  function branch(parent: string | null, depth: number): React.ReactNode {
    return plan.periods.filter(item => item.parent === parent).map(item => <div key={item.id}>
      <section className="plan-period" style={{ marginInlineStart: depth * 8 }}>{render(item)}</section>
      {branch(item.id, depth + 1)}
    </div>);
  }
  return <>{branch(null, 0)}</>;
}

export function PlanEditor({ initial, projects, balance, preview }: Props) {
  const { t } = useI18n();
  const [plan, set] = useState(initial);
  function render(item: PlanPeriod) {
    const children = plan.periods.filter(p => p.parent === item.id);
    const parent = plan.periods.find(p => p.id === item.parent);
    const choices = horizons.slice(parent ? horizons.indexOf(parent.horizon) + 1 : 0);
    const next = horizons.at(horizons.indexOf(item.horizon) + 1);
    const allocated = new Set(item.allocations.map(row => row.projectId));
    const unused = projects.find(p => !allocated.has(p.id));
    const edit = (fn: (period: PlanPeriod) => void) => {
      const changed = { ...item, protected: [...item.protected], allocations: [...item.allocations] };
      fn(changed);
      set({ ...plan, periods: plan.periods.map(period => period === item ? changed : period) });
    };
    return <>
      <div className="plan-grid">
        <label>{t("planning.horizon")}<select value={item.horizon} onChange={e => { edit(p => { p.horizon = choices[e.target.selectedIndex]; }); }}>
          {choices.map(level => <option key={level} value={level} disabled={children.some(child => horizons.indexOf(child.horizon) <= horizons.indexOf(level))}>{t(`planning.${level}`)}</option>)}
        </select></label>
        <Times range={item} set={(key, at) => { edit(p => { p[key] = at; }); }} />
        <label>{t("planning.reviewAt")}<input required type="datetime-local" step="any" value={localInput(item.reviewAt)}
          onChange={e => { edit(p => { p.reviewAt = Date.parse(e.target.value); }); }} /></label>
      </div>
      <p>{t("planning.periodHint")}</p>
      {item.protected.map((slot, index) => <section key={index}><h5>{t("planning.protected")}</h5><div className="plan-grid">
        <Times range={slot} set={(key, at) => { edit(p => { p.protected[index] = { ...slot, [key]: at }; }); }} />
        <button type="button" className="btn quiet" onClick={() => { edit(p => { p.protected.splice(index, 1); }); }}>{t("planning.remove")}</button>
      </div></section>)}
      <button type="button" className="btn quiet" disabled={item.protected.length >= 64} onClick={() => { edit(p => {
        p.protected.push({ startAt: p.startAt, endAt: Math.min(p.startAt + 3600000, p.endAt) });
      }); }}>{t("planning.addProtected")}</button>
      {item.allocations.map((row, index) => <section key={index} className="plan-record">
        <Allocation projects={projects.filter(p => p.id === row.projectId || !allocated.has(p.id))}
          row={row} balance={balance} edit={fn => { edit(p => {
            const updated = structuredClone(row);
            fn(updated);
            p.allocations[index] = updated;
          }); }} />
        {item.allocations.length > 1 && <button type="button" className="btn quiet" onClick={() => { edit(p => { p.allocations.splice(index, 1); }); }}>{t("planning.remove")}</button>}
      </section>)}
      {unused && item.allocations.length < 64 && <button type="button" className="btn quiet"
        onClick={() => { edit(p => { p.allocations.push(allocate(unused.id, 0)); }); }}>{t("planning.addProject")}</button>}
      {next && plan.periods.length < 64 && <button type="button" className="btn quiet" onClick={() => { set({
        ...plan, periods: [...plan.periods, { ...structuredClone(item), id: crypto.randomUUID(), parent: item.id, horizon: next, protected: [] }],
      }); }}>{t("planning.addPeriod")}</button>}
      {!children.length && plan.periods.length > 1 && <button type="button" className="btn quiet"
        onClick={() => { set({ ...plan, periods: plan.periods.filter(p => p !== item) }); }}>{t("planning.remove")}</button>}
    </>;
  }
  return <form className="project-fields" onSubmit={e => { e.preventDefault(); preview(plan); }}>
    <h3>{t("planning.scenario")}</h3>
    <p>{t("planning.defaults")}</p>
    <label>{t("planning.currency")}<input required pattern="[A-Z]{3}" maxLength={3} value={plan.currency}
      onChange={e => { set({ ...plan, currency: e.target.value.toUpperCase() }); }} /></label>
    <PeriodTree plan={plan} render={render} />
    {plan.periods.length < 64 && <button type="button" className="btn quiet" onClick={() => {
      const last = plan.periods.reduce((a, b) => a.endAt > b.endAt ? a : b);
      const endAt = last.endAt + (last.endAt - last.startAt);
      set({ ...plan, periods: [...plan.periods, { ...structuredClone(last), parent: null, id: crypto.randomUUID(),
        startAt: last.endAt, reviewAt: endAt, endAt, protected: [] }] });
    }}>{t("planning.addRoot")}</button>}
    <button className="btn" type="submit">{t("planning.compare")}</button>
  </form>;
}
