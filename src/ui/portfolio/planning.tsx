import { useEffect, useState } from "react";
import type { PlanAllocation, PlanObservation, PlanPeriod, PortfolioPlan, PortfolioPlanRequest } from "@the-metafactory/cortex/desk-api";
import type { HierarchyData } from "@desk/portfolio";
import { planningClient, type PlanningView } from "@desk/planning";
import { newRequestId, type RequestId } from "@desk/request-id";
import { BalanceShares } from "../balance-shares";
import { useI18n } from "../i18n";
import { localInput, measures, PeriodTree, PlanEditor, weeklyDraft } from "./plan-editor";

const client = planningClient((path, init) => fetch(path, init));
interface Props { portfolio: HierarchyData }
type Assessment = NonNullable<PlanningView["actuals"]>;
interface Pending { input: PortfolioPlanRequest; id: RequestId }

export function savedTargets(saved: PortfolioPlan | null | undefined, currency: string) {
  const targets = new Map<string, number>();
  const key = (period: PlanPeriod, row: PlanAllocation) =>
    JSON.stringify([period.id, period.startAt, period.endAt, row.projectId, row.measure]);
  for (const period of saved?.periods ?? []) {
    for (const row of period.allocations) {
      if (row.measure === "costMinor" && saved?.currency !== currency) continue;
      targets.set(key(period, row), row.targetBps);
    }
  }
  return (period: PlanPeriod, row: PlanAllocation) => targets.get(key(period, row));
}

function AssessmentView({ plan, facts, portfolio, balance, saved }: Props & Pick<PlanningView, "balance"> & { saved?: PortfolioPlan | null; plan: PortfolioPlan; facts: Assessment }) {
  const { locale, t, number } = useI18n();
  const pct = (n: number | null) => n === null ? t("planning.unknown") : number(n / 100) + "%";
  const date = (ms: number) => new Date(ms).toLocaleString(locale);
  const savedTarget = savedTargets(saved, plan.currency);
  const readings = new Map(facts.rows.map(row => [JSON.stringify([row.periodId, row.projectId]), row]));
  const projects = new Map(portfolio.projects.map(row => [row.id, row]));
  return <PeriodTree plan={plan} render={item => {
    const summary = facts.periods.find(p => p.periodId === item.id);
    return <>
      <h4>{t(`planning.${item.horizon}`)} {summary?.active && <small>{t("planning.active")}</small>}</h4>
      <p>{date(item.startAt)} – {date(item.endAt)}</p>
      <p>{t(summary?.reviewDue ? "planning.due" : "planning.reviewAt")} · {date(item.reviewAt)}</p>
      {summary?.protectedTime && <strong>{t("planning.protected")}</strong>}
      {item.protected.map((slot, i) => <p key={i}>{t("planning.protected")} · {date(slot.startAt)} – {date(slot.endAt)}</p>)}
      {item.allocations.map(row => {
        const reading = readings.get(JSON.stringify([item.id, row.projectId]));
        const project = projects.get(row.projectId);
        const before = savedTarget(item, row);
        return <section key={row.projectId} className="plan-record">
          <h4>{project?.title ?? row.projectId} · {t(`planning.${row.measure}`)}</h4>
          {saved !== undefined && <p>{t(before === undefined ? "planning.targetProposal" :
            before === row.targetBps ? "planning.sameTarget" : "planning.targetChange", {
            before: pct(before ?? null), after: pct(row.targetBps),
          })}</p>}
          {row.areaId && <p>{t("planning.area")} · {balance?.find(area => area.areaId === row.areaId)?.areaTitle ?? row.areaId}</p>}
          <div className="plan-grid">
            <span>{t("planning.target")} <b>{pct(row.targetBps)}</b></span>
            <span>{t("planning.actual")} <b>{pct(reading?.actualBps ?? null)}</b></span>
            <span>{t("planning.drift")} <b>{pct(reading?.driftBps ?? null)}</b></span>
          </div>
          {reading?.driftAlert && <strong>{t("planning.alert")}</strong>}
          <p>{t("planning.tolerance")} · {number(row.driftBps / 100)}</p>
          {measures.map(key => {
            const used = reading?.used[key];
            return <div className="plan-measure" key={key}>
              <span>{t(`planning.${key}`)} {key === "costMinor" && plan.currency}</span>
              <b>{used == null ? t("planning.unknown") : number(used)}</b>
              {key !== "outcomes" && <span><b data-pressure={reading?.pressures[key]}>{t(`planning.${reading?.pressures[key] ?? "unknown"}`)}</b>
                {" · "}{t("planning.soft")} {number(row.limits[key].soft)} · {t("planning.hard")} {number(row.limits[key].hard)}</span>}
            </div>;
          })}
        </section>;
      })}
    </>;
  }} />;
}

function RecordReading({ portfolio, currency, save }: Props & { currency?: string; save: (event: PlanObservation) => void }) {
  const { t } = useI18n();
  const work = portfolio.work?.filter(row => row.projects.length);
  if (!work?.length) return null;
  return <details><summary>{t("planning.record")}</summary>
    <p>{t("planning.reading")}</p>
    <form className="project-fields" onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const field = (key: string) => {
        const value = data.get(key);
        return typeof value === "string" ? value : "";
      };
      const event: PlanObservation = { id: crypto.randomUUID(), workId: field("work"),
        currency: field("currency"), at: Date.parse(field("at")) };
      for (const key of measures) if (data.get(key) !== "") event[key] = Number(data.get(key));
      save(event);
    }}>
      <label>{t("planning.work")}<select required name="work"><option value="" />
        {work.map(item => <option key={item.id} value={item.id}>{item.title} · {item.source}</option>)}</select></label>
      <div className="plan-grid">
        <label>{t("planning.currency")}<input name="currency" defaultValue={currency} required pattern="[A-Z]{3}" /></label>
        <label>{t("planning.observed")}<input required name="at" type="datetime-local" defaultValue={localInput(Date.now())} step="any" /></label>
        {measures.map(key => <label key={key}>{t(`planning.${key}`)}<input type="number" name={key} min="0" max="4503599627370495" /></label>)}
      </div>
      <label className="plan-confirm"><input required type="checkbox" /> {t("planning.confirmReading")}</label>
      <button className="btn">{t("planning.saveReading")}</button>
    </form>
  </details>;
}

export function PortfolioPlanning({ portfolio }: Props) {
  const { t, locale } = useI18n();
  const [view, setView] = useState<PlanningView>();
  const [draft, edit] = useState<PortfolioPlan>();
  const [busy, setBusy] = useState(true);
  const [failure, fail] = useState<"invalid" | "unavailable">();
  const [retry, setRetry] = useState<Pending>();
  const [tick, reload] = useState(0);
  const projects = portfolio.projects.filter(p => p.lifecycle !== "archived");
  useEffect(() => {
    let live = true;
    void client.read().then(result => {
      if (!live) return;
      if (result.ok) setView(result.data);
      else fail("unavailable");
      setBusy(false);
    });
    return () => { live = false; };
  }, [tick]);

  const evidence = view?.handoff;
  const now = Date.now();
  const handoff = evidence && evidence.observedAt <= now && now < evidence.expiresAt ? evidence : null;
  useEffect(() => {
    if (!evidence) return;
    const timer = setTimeout(() => {
      setView(current => current?.handoff === evidence ? { ...current, handoff: null } : current);
    }, Math.max(0, Math.min(60000, evidence.expiresAt - Date.now())));
    return () => { clearTimeout(timer); };
  }, [evidence]);

  async function send(input: PortfolioPlanRequest, id = newRequestId()) {
    if (busy) return;
    setBusy(true);
    fail(undefined);
    setRetry(undefined);
    const result = await client.submit(input, id);
    setBusy(false);
    if (!result.ok) {
      fail(result.status === 400 ? "invalid" : "unavailable");
      if (!result.status && input.action.kind !== "compare") setRetry({ input, id });
      return;
    }
    setView(result.data);
    edit(result.data.scenario ?? undefined);
  }

  function cancel() {
    edit(undefined);
    fail(undefined);
    setRetry(undefined);
    setView(undefined);
    setBusy(true);
    reload(n => n + 1);
  }

  return <section className="portfolio-planning" aria-busy={busy}>
    <h2>{t("planning.title")}</h2>
    <p>{t("planning.scope")}</p>
    {busy && <p role="status">{t("planning.loading")}</p>}
    {view && <BalanceShares areas={view.balance ?? []} />}
    {failure && <div role="alert"><p>{t(`planning.${failure}`)}</p>
      {retry && <button className="btn" onClick={() => { void send(retry.input, retry.id); }}>{t("planning.retry")}</button>}
      <button className="btn quiet" onClick={cancel}>{t("planning.reload")}</button></div>}
    {view && <fieldset disabled={busy || failure === "unavailable"}>
      {!draft && <>
        {view.receipt && <p role="status">{t("planning.saved")} · {new Date(view.receipt.at).toLocaleString(locale)}</p>}
        {!projects.length ? <p>{t("planning.noProject")}</p> :
          <button type="button" className="btn" onClick={() => { edit(view.approved ?? weeklyDraft(projects[0].id)); }}>
            {t(view.approved ? "planning.edit" : "planning.create")}
          </button>}
        <RecordReading key={view.version} portfolio={portfolio} currency={view.approved?.currency}
          save={observation => { void send({ expectedVersion: view.version, approved: true, action: { kind: "observe", observation } }); }} />
      </>}
      {draft && !view.scenario && <PlanEditor initial={draft} balance={view.balance} projects={projects}
        preview={plan => { void send({ expectedVersion: view.version, action: { kind: "compare", plan } }); }} />}
      {draft && view.scenario && view.comparison && <>
        <h3>{t("planning.preview")}</h3>
        <p role="status">{t("planning.unsaved")}</p>
        <AssessmentView saved={view.approved} balance={view.balance} portfolio={portfolio} plan={draft} facts={view.comparison} />
        <form onSubmit={e => {
          e.preventDefault();
          void send({ expectedVersion: view.version, approved: true, action: { kind: "approve", plan: draft } });
        }}>
          <label className="plan-confirm"><input type="checkbox" required /> {t("planning.confirm")}</label>
          <button type="submit" className="btn">{t("planning.approve")}</button>
          <button type="button" className="btn quiet" onClick={() => { setView({ ...view, scenario: null, comparison: null }); }}>{t("planning.back")}</button>
        </form>
      </>}
      {draft && <button type="button" className="btn quiet" onClick={cancel}>{t("hierarchy.cancel")}</button>}
      <h3>{t(draft ? "planning.savedPlan" : "planning.approved")}</h3>
      {view.approved && view.actuals ? <AssessmentView balance={view.balance} portfolio={portfolio} plan={view.approved} facts={view.actuals} /> : <p>{t("planning.empty")}</p>}
      <details><summary>{t("planning.ranger")}</summary>
        <p>{t("planning.explain")}</p>
        {handoff?.entries.map(({ preview, priority }) => {
          const period = view.approved?.periods.find(row => row.id === preview.periodId);
          const project = portfolio.projects.find(row => row.id === preview.projectId);
          return period && <p key={JSON.stringify([preview.periodId, preview.projectId])}>
            <b>{project?.title ?? preview.projectId}</b> · {t(`planning.${period.horizon}`)} · {t(`planning.${preview.measure}`)} · {t(priority ? "planning.priority" : "planning.limitOnly")}
            {preview.protectedTime && <> · {t("planning.protected")}</>}
          </p>;
        })}
        <p>{handoff ? t("planning.evidence") + " " + new Date(handoff.expiresAt).toLocaleString(locale) : t("planning.noPreview")}</p>
      </details>
    </fieldset>}
  </section>;
}
