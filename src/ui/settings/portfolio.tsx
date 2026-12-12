import { PortfolioPlanning } from "../portfolio/planning";
import { WorkReview } from "../portfolio/review";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Hierarchy } from "../portfolio/hierarchy";
import { newRequestId } from "@desk/request-id";
import { portfolioClient, type Catalog, type Change, type Entry, type Observation, type ReviewSchedule } from "@desk/portfolio";
import { useI18n, type TextKey } from "../i18n";

type Label = TextKey extends infer K ? K extends `portfolio.${infer Name}` ? Name : never : never;
function useLabel() {
  const { t } = useI18n();
  return (name: Label) => t(`portfolio.${name}`);
}
type Save = (change: Change) => Promise<boolean>;
const live = portfolioClient((path, init) => fetch(path, init));
function text(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}
const audiences = ["public", "office"] as const;
const shares = (data: FormData) => audiences.filter(key => data.has(key));
const lifecycles = ["draft", "active", "paused", "completed", "archived"] as const;
const cadence = ["weekly", "monthly", "quarterly"] as const;
const ratings = ["on-track", "at-risk", "off-track"] as const;

function Release({ current }: { current: Entry["share"] }) {
  const l = useLabel();
  return <fieldset><legend>{l("share")}</legend>{audiences.map(key =>
    <label className="settings-calendar" key={key}><input type="checkbox" name={key} defaultChecked={current.includes(key)} />{l(key)}</label>)}</fieldset>;
}

function Form({ children, action, submit }: { children: ReactNode; action: Label; submit: (data: FormData) => Promise<boolean> | undefined }) {
  const l = useLabel();
  const [revision, reset] = useState(0);
  return <form key={revision} autoComplete="off" className="settings-add" onSubmit={e => {
    e.preventDefault();
    void submit(new FormData(e.currentTarget))?.then(saved => {
      if (saved) reset(n => n + 1);
    });
  }}>{children}<button className="btn" type="submit">{l(action)}</button></form>;
}

function Projects({ project, save, entries, hasHistory }: { hasHistory?: boolean; project?: Extract<Entry, { kind: "project" }>; save: Save; entries: Entry[] }) {
  const l = useLabel();
  return <>
    <Form action="save" submit={data => {
      const id = project?.id ?? text(data, "id");
      const lifecycle = lifecycles.find(key => key === text(data, "life"));
      if (lifecycle && (project || !entries.some(row => row.id === id))) {
        return save({ op: "project", project: { id, lifecycle, title: text(data, "name"), share: shares(data) } });
      }
    }}>
      {!project && <label>{l("id")}<input required name="id" pattern={"P[A-Za-z0-9_\\-]{1,127}"} onInput={e => { e.currentTarget.setCustomValidity(entries.some(row => row.id === e.currentTarget.value.trim()) ? l("invalid") : ""); }} /></label>}
      <label>{l("name")}<input required name="name" maxLength={512} defaultValue={project?.title} /></label>
      <label>{l("life")}<select name="life" defaultValue={project?.lifecycle}>{lifecycles.map(key =>
        <option key={key} value={key}>{l(key)}</option>)}</select></label>
      <Release current={project?.share ?? []} />
    </Form>
    {project && hasHistory && <p>{l("archiveAdvice")}</p>}
    {project && !hasHistory && <Form action="delete" submit={() => { return save({ op: "delete", id: project.id }); }}>
      <label className="settings-calendar"><input type="checkbox" required />{l("confirm")}</label>
    </Form>}
  </>;
}

interface Section { entry: Entry; data: Catalog; save: Save }

function Links({ entry, data, save }: Section) {
  const l = useLabel();
  const from = entry.id;
  const existing = data.assignments.filter(a => a.from === from);
  const native = data.links.filter(a => a.from === from && a.origin === "native");
  const possible = data.records.filter(row => row.kind !== "project" &&
    (entry.kind === "project" || native.some(a => a.to === row.id)));
  const [choice, choose] = useState("");
  const to = possible.find(row => row.id === choice)?.id ?? possible[0]?.id;
  const current = existing.find(a => a.to === to);
  return <details><summary>{l("links")}</summary>
    {entry.kind === "goal" && <p>{l("native")}</p>}
    {existing.map(edge => <p key={edge.to}>{edge.to} {edge.primary && l("primary")} {edge.weight}
      <button type="button" className="btn quiet" onClick={() => { void save({ op: "remove", from, to: edge.to }); }}>{l("remove")}</button></p>)}
    {to && <>
      <p className="faint">{l("switch")}</p>
      <label>{l("parent")}<select name="parent" value={to} onChange={e => { choose(e.target.value); }}>{possible.map(row =>
        <option key={row.id} value={row.id}>{row.id} · {row.title}</option>)}</select></label>
      <Form key={to + (current ? "/assigned" : "/new")} action="link" submit={d => { return save({ op: "assign", from, to, confirmed: true,
        primary: d.has("primary"), share: shares(d), weight: text(d, "weight") ? Number(text(d, "weight")) : undefined }); }}>
        <label className="settings-calendar"><input name="primary" type="checkbox" defaultChecked={current?.primary} />{l("primary")}</label>
        <label>{l("weight")}<input name="weight" type="number" step="any" min={0} defaultValue={current?.weight} /></label>
        <Release current={current?.share ?? []} />
      </Form>
    </>}
  </details>;
}

type RecordEvent = (input: Observation) => Promise<boolean>;

function Reviews({ events, record, effective }: { events: Observation[]; record: RecordEvent; effective?: ReviewSchedule }) {
  const l = useLabel();
  const schedule = events.findLast(e => e.type === "schedule");
  const lastReview = effective ? effective.lastReview : events.findLast(e => e.type === "review")?.at;
  const assessment = events.findLast(e => e.type === "assessment");
  return <details><summary>{l("schedule")}</summary>
    <p>{l("timing")}</p>
    {effective ? <p>{l("effective")} · {l(effective.cadence)} · {effective.nextReview
      ? <>{l(effective.overdue ? "overdue" : "due")} {effective.nextReview}</>
      : l("unscheduled")}</p> : <p className="faint">{l("historyOnly")}</p>}
    {lastReview && <p>{l("last")} · {lastReview}</p>}
    {schedule && <p>{l("pastSchedule")} · {l(schedule.cadence ?? "default")} {schedule.once}</p>}
    <Form action="plan" submit={d => { return record({ type: "schedule", cadence: cadence.find(k => k === text(d, "cadence")), once: text(d, "once") || undefined }); }}>
      <label>{l("cadence")}<select name="cadence" key={effective?.cadence ?? ""} defaultValue={effective?.cadence ?? ""}><option value="">{l("default")}</option>
        {cadence.map(k => <option key={k} value={k}>{l(k)}</option>)}</select></label>
      <label>{l("once")}<input type="date" name="once" key={effective?.once ?? ""} defaultValue={effective?.once ?? ""} /></label>
    </Form>
    <button className="btn" type="button" onClick={() => { void record({ type: "review", at: new Date().toISOString() }); }}>{l("review")}</button>
    <Form action="rate" submit={d => { return record({ type: "assessment", at: new Date().toISOString(), status: ratings.find(k => k === text(d, "rating")) ?? null }); }}>
      <label>{l("assessment")}<select name="rating" defaultValue={assessment?.status ?? ""}><option value="">{l("clear")}</option>
        {ratings.map(k => <option key={k} value={k}>{l(k)}</option>)}</select></label>
    </Form>
  </details>;
}

function Metrics({ events, record, data, entry, save }: Section & { events: Observation[]; record: RecordEvent }) {
  const l = useLabel();
  const metrics = events.filter(e => e.type === "metric");
  const measurementIds = useMemo(() => new Set(data.history.flatMap(row =>
    row.input.type === "metric" ? [row.input.measurement] : [])), [data.history]);
  const [measurement, select] = useState("");
  const metric = metrics.findLast(e => e.measurement === measurement);
  const samples = events.filter(e => e.type === "sample").filter(e => e.measurement === measurement);
  const [sensor, setSensor] = useState("");
  const membership = data.memberships.find(m => m.id === measurement && m.goal === entry.id);
  return <details><summary>{l("metrics")}</summary>
    <label>{l("measurement")}<select name="metric" value={measurement} onChange={e => { select(e.target.value); setSensor(""); }}>
      <option value="">{l("new")}</option>{Array.from(new Set(metrics.map(m => m.measurement))).map(id => <option key={id}>{id}</option>)}
    </select></label>
    <Form key={measurement} action="metric" submit={d => {
      if (!metric && measurementIds.has(text(d, "measurement"))) return;
      const name = text(d, "sensor");
      const baseline = text(d, "baseline");
      const id = measurement || text(d, "measurement");
      return record({ type: "metric", measurement: id, direction: text(d, "direction") === "higher" ? "higher" : "lower",
        baselineAt: baseline || undefined,
        sensor: name ? { name, freshHours: Number(text(d, "hours")), overrideHours: Number(text(d, "override")) || undefined } : undefined }).then(saved => {
        if (saved) { select(id); setSensor(""); }
        return saved;
      });
    }}>
      {!metric && <label>{l("measurement")}<input required name="measurement" onInput={e => { e.currentTarget.setCustomValidity(measurementIds.has(e.currentTarget.value.trim()) ? l("duplicate") : ""); }} /></label>}
      <label>{l("direction")}<select name="direction" defaultValue={metric?.direction}><option value="higher">{l("higher")}</option><option value="lower">{l("lower")}</option></select></label>
      <label>{l("sensor")}<input name="sensor" readOnly={!!metric} value={metric ? metric.sensor?.name ?? "" : sensor} onChange={e => { setSensor(e.target.value); }} /></label>
      {(metric?.sensor ?? sensor) && <>
        <label>{l("hours")}<input name="hours" required type="number" min={1} max={87600} defaultValue={metric?.sensor?.freshHours} /></label>
        <label>{l("override")}<input name="override" type="number" min={1} max={87600} defaultValue={metric?.sensor?.overrideHours} /></label>
      </>}
      {metric && <label>{l("baseline")}<select name="baseline" defaultValue={metric.baselineAt ?? ""}>
        <option value="">{l("noBaseline")}</option>
        {metric.baselineAt && !samples.some(s => s.at === metric.baselineAt) &&
          <option value={metric.baselineAt}>{metric.baselineAt} · {l("missingSample")}</option>}
        {samples.map(s => <option key={s.at} value={s.at}>{s.at} · {s.value} {s.unit}</option>)}
      </select></label>}
    </Form>
    {metric && <div key={`rule-${measurement}`}>
      <Form action="sample" submit={d => { return record({ type: "sample", measurement, at: new Date().toISOString(), value: Number(text(d, "value")), unit: text(d, "unit") }); }}>
        <label>{l("value")}<input name="value" type="number" required step="any" /></label>
        <label>{l("unit")}<input required name="unit" /></label>
      </Form>
      {metric.sensor && <div>{([true, false] as const).map(available =>
        <button className="btn quiet" type="button" key={String(available)} onClick={() => {
          void record({ type: "availability", measurement, available, at: new Date().toISOString() });
        }}>{l(available ? "restore" : "outage")}</button>)}</div>}
      <h3>{l("rule")}</h3><p>{l("ruleHint")}</p>
      <Form action="approve" submit={d => { return record({ type: "rule", measurement, confirmed: true,
        rule: { id: text(d, "ruleId"), unit: text(d, "ruleUnit"), threshold: Number(text(d, "threshold")), tolerance: Number(text(d, "tolerance")),
          graceHours: Number(text(d, "grace")), signal: text(d, "signal") === "at-risk" ? "at-risk" : "off-track" } }); }}>
        <label>{l("ruleId")}<input name="ruleId" required /></label>
        <label>{l("unit")}<input name="ruleUnit" required /></label>
        <label>{l("threshold")}<input name="threshold" type="number" step="any" required /></label>
        <label>{l("tolerance")}<input name="tolerance" type="number" step="any" min={0} required /></label>
        <label>{l("grace")}<input name="grace" type="number" min={0} max={87600} required /></label>
        <label>{l("signal")}<select name="signal"><option value="at-risk">{l("at-risk")}</option><option value="off-track">{l("off-track")}</option></select></label>
      </Form>
      <button type="button" className="btn quiet" onClick={() => { void record({ type: "rule", measurement, confirmed: true, rule: null }); }}>{l("revoke")}</button>
      <details><summary>{l("history")}</summary>{events.map((e, i) => e.type === "rule" && e.measurement === measurement &&
        <p key={i}>{e.rule ? [e.rule.id, e.rule.threshold, e.rule.unit, l("tolerance"), e.rule.tolerance, l("grace"), e.rule.graceHours, l(e.rule.signal)].join(" · ") : l("revoke")}</p>)}</details>
      <Form action="masked" submit={d => { return save({ op: "publish-metric", id: measurement, goal: entry.id, share: shares(d) }); }}>
        <Release current={membership?.active ? membership.share : []} />
      </Form>
    </div>}
  </details>;
}

function Editor({ entry, data, save }: Section) {
  const l = useLabel();
  const events = data.history.filter(row => row.id === entry.id).map(row => row.input);
  const record: RecordEvent = input => save({ op: "observe", id: entry.id, input });
  return <>
    <h3>{l(entry.kind)} · {entry.id} · {l(entry.lifecycle)}</h3>
    {entry.kind === "project" ? <Projects hasHistory={events.length > 0} project={entry} entries={data.records} save={save} /> :
      <><p>{l("owner")}</p><Form action="publish" submit={d => { return save({ op: "publish", id: entry.id, share: shares(d) }); }}>
        <Release current={entry.share} />
      </Form></>}
    {entry.kind !== "mission" && <Links entry={entry} data={data} save={save} />}
    <Reviews events={events} record={record} effective={data.reviewSchedules?.find(row => row.id === entry.id)} />
    {entry.kind === "goal" && <Metrics entry={entry} data={data} save={save} events={events} record={record} />}
  </>;
}

function Navigator({ records, selected, select, projectsReady }: {
  records: Entry[]; selected: string; select: (id: string) => void; projectsReady: boolean;
}) {
  const l = useLabel();
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase();
  const matches = records.filter(row => (row.id + " " + row.title).toLocaleLowerCase().includes(term));
  return <nav className="portfolio-nav" aria-label={l("record")}>
    <input name="filter" type="search" aria-label={l("filter")} placeholder={l("filter")} value={query}
      onInput={e => { setQuery(e.currentTarget.value); }} />
    {!matches.length && term && <p role="status">{l("empty")}</p>}
    {(["mission", "goal", "project"] as const).map(kind => {
      const rows = matches.filter(row => row.kind === kind);
      if (!rows.length && (kind !== "project" || term || !projectsReady)) return null;
      return <div key={kind}>
        <h3>{l(`${kind}s`)} <span>{rows.length}</span></h3>
        {!rows.length && <p className="faint">{l("noProjects")}</p>}
        {rows.map(row => <button type="button" key={row.id} aria-current={row.id === selected}
          onClick={() => { select(row.id); }}>
          <span>{row.id}</span><span>{row.title}<small>{l(row.lifecycle)}</small></span>
        </button>)}
      </div>;
    })}
  </nav>;
}

type Selection = { mode: "first" } | { mode: "create" } | { mode: "record"; id: string };

export function Portfolio({ client = live, workspace = false }: { client?: typeof live; workspace?: boolean }) {
  const l = useLabel();
  const [data, setData] = useState<Catalog>();
  const { t } = useI18n();
  const [tab, setTab] = useState<"tree" | "records" | "work" | "planning">("records");
  const [days, setDays] = useState(7);
  const initial: Selection = workspace ? { mode: "first" } : { mode: "create" };
  const [selection, choose] = useState<Selection>(initial);
  const select = (id: string) => { choose({ mode: "record", id }); };
  const [status, setStatus] = useState<Label | undefined>(workspace ? "busy" : undefined);
  useEffect(() => {
    if (!workspace) return;
    let current = true;
    void client.read().then(result => {
      if (!current) return;
      if (result.ok) setData(result.data);
      setStatus(result.ok ? undefined : "error");
    });
    return () => { current = false; };
  }, [client, workspace]);
  const [load, reload] = useState(0);
  const recordIds = useMemo(() => new Set(data?.records.map(row => row.id)), [data?.records]);
  const projectsReady = data?.coverage.projects === "ready";
  const busy = status === "busy";
  async function run(change?: Change, interval = days) {
    if (busy) return false;
    setStatus("busy");
    const result = data && change
      ? await client.write({ expectedVersion: data.version, change }, newRequestId())
      : await client.read(interval);
    if (!result.ok) {
      if (result.status !== 400) { setData(undefined); choose(initial); }
      setStatus(result.status === 409 ? "conflict" : result.status === 400 ? "invalid" : "error");
      return false;
    }
    if (change && data?.portfolio) {
      const fresh = await client.read(interval);
      if (!fresh.ok) {
        setData(undefined);
        choose(initial);
        setStatus("error");
        return false;
      }
      setData(fresh.data);
    } else setData(result.data);
    if (!change) { if (interval === days) reload(n => n + 1); setDays(interval); }
    if (change?.op === "project") select(change.project.id);
    setStatus(change ? "saved" : undefined);
    return true;
  }
  const save: Save = change => run(change);
  const records = data?.records.filter(row => projectsReady || row.kind !== "project") ?? [];
  const entry = selection.mode === "record" ? records.find(row => row.id === selection.id) :
    selection.mode === "first" ? records[0] : undefined;
  const portfolio = data?.portfolio;
  const work = workspace && tab === "work" && portfolio?.discovery;
  const planning = workspace && tab === "planning" && portfolio?.status === "ready" && !!portfolio.discovery;
  const tree = workspace && tab === "tree" && portfolio?.status === "ready";
  const canCreate = projectsReady && !portfolio;
  const creating = canCreate && (selection.mode === "create" || (!workspace && !entry));
  return <section className="settings-section portfolio">
    <div className="portfolio-head"><h2>{l("title")}</h2>
    {workspace && portfolio?.status === "ready" && <div className="seg">
      <button type="button" disabled={busy} aria-pressed={!tree && !work && !planning} onClick={() => { setTab("records"); }}>{t("hierarchy.record")}</button>
      <button type="button" disabled={busy} aria-pressed={tree} onClick={() => { setTab("tree"); }}>{t("hierarchy.hierarchy")}</button>
      {portfolio.discovery && <button type="button" disabled={busy} aria-pressed={planning} onClick={() => { setTab("planning"); }}>{t("planning.title")}</button>}
      {portfolio.discovery && <button type="button" disabled={busy} aria-pressed={!!work} onClick={() => { setTab("work"); }}>
        {t("discovery.review")} · {portfolio.discovery.inbox.length}
      </button>}
    </div>}
    {workspace && canCreate && !tree && !work && !planning && <button className="btn" type="button" disabled={busy} onClick={() => { choose({ mode: "create" }); }}>{l("create")}</button>}
    <button className="btn quiet" type="button" disabled={busy} onClick={() => { void run(); }}>{l(data || status ? "reload" : "load")}</button></div>
    {status && <p role={busy || status === "saved" ? "status" : "alert"}>{l(status)}</p>}
    {data && <fieldset disabled={busy} key={load}>
      {!projectsReady && <p role="alert">{l("project")} · {l("unavailable")}</p>}
      {data.coverage.goals === "unavailable" && <p role="alert">{l("goal")} · {l("unavailable")}</p>}
      {data.coverage.missions === "unavailable" && <p role="alert">{l("mission")} · {l("unavailable")}</p>}
      {workspace && portfolio?.status === "unavailable" && <p role="status">{t("hierarchy.unavailable")}</p>}
      {planning ? <PortfolioPlanning portfolio={portfolio} /> : work ? <WorkReview portfolio={portfolio} discovery={work} days={days}
        change={interval => { if (interval !== days) void run(undefined, interval); }} submit={async action => {
          if (busy) return false;
          setStatus("busy");
          const code = await client.discover(action, work.version, days, newRequestId());
          if (code !== 200) {
            if (code === 400) { setStatus("invalid"); return false; }
            setData(undefined);
            setStatus(code === 409 ? "conflict" : "error");
            return false;
          }
          const fresh = await client.read(days);
          if (!fresh.ok || !fresh.data.portfolio?.discovery) {
            setData(undefined);
            setStatus("error");
            return false;
          }
          setData(fresh.data);
          setStatus("saved");
          return true;
        }} /> : tree ? <Hierarchy projects={portfolio.projects}
        editor={portfolio.editor} records={records} saving={busy}
        inspect={id => { select(id); setTab("records"); }} submit={async project => {
          if (busy || !portfolio.editor) return false;
          setStatus("busy");
          const result = await client.submitProject({
            confirmed: true, expectedRevision: portfolio.editor.revision, project,
            ...(portfolio.editor.requiresUpgrade === 1 ? { upgradeFrom: 1 as const } : {}),
          }, newRequestId());
          if (!result.ok) {
            if (result.status === 400) { setStatus("invalid"); return false; }
            setData(undefined);
            choose(initial);
            setStatus(result.status === 409 ? "conflict" : "error");
            return false;
          }
          const fresh = await client.read(days);
          const valid = fresh.ok && fresh.data.portfolio?.status === "ready";
          setData(valid ? fresh.data : undefined);
          setStatus(valid ? "saved" : "error");
          return valid;
        }} /> : <>
      <div className={workspace ? "portfolio-grid" : undefined}>
      {workspace ? <Navigator records={records} selected={entry?.id ?? ""} select={select} projectsReady={projectsReady} /> :
      <label>{l("record")}<select name="record" value={entry?.id ?? ""} onChange={e => { if (e.target.value) select(e.target.value); else choose({ mode: "create" }); }}>
        <option value="" disabled={!canCreate}>{l(canCreate ? "create" : "choose")}</option>
        {records.map(row => <option key={row.id} value={row.id}>{row.id} · {row.title}</option>)}
      </select></label>}
      <div className="portfolio-inspector">
      {workspace && entry && <h2>{entry.title}</h2>}
      {workspace && creating && <h3>{l("create")}</h3>}
      {entry ? <Editor key={entry.id} entry={entry} data={data} save={save} /> : creating ?
        <Projects save={save} entries={data.records} /> : workspace && records.length > 0 && <p className="faint">{l("inspect")}</p>}
      </div>
      </div>
      {data.assignments.filter(edge => (!edge.from.startsWith("P") || projectsReady) && !recordIds.has(edge.from)).map(({ from, to }) =>
        <button className="btn quiet" key={from + "/" + to} type="button" onClick={() => { void save({ op: "remove", from, to }); }}>
          {l("remove")} · {from} → {to}
        </button>)}
      {data.publications.filter(row => !row.active).map(row =>
        <button className="btn quiet" key={row.id} type="button" onClick={() => { void save({ op: "publish", id: row.id, share: [] }); }}>{l("revokeShare")} · {row.id}</button>)}
      {data.memberships.filter(row => !row.active).map(row =>
        <button className="btn quiet" key={row.id} type="button" onClick={() => { void save({ op: "publish-metric", id: row.id, goal: row.goal, share: [] }); }}>{l("revokeShare")} · {row.goal} · {row.id}</button>)}
      </>}
    </fieldset>}
  </section>;
}
