import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { OutcomeRequest, OutcomeReview, OutcomeWorkspace } from "@the-metafactory/cortex/desk-api";
import type { DeskItem } from "@desk/types";
import { outcomesClient, results } from "@desk/outcomes";
import { portfolioClient, type Entry as RecordEntry } from "@desk/portfolio";
import { newRequestId, type RequestId } from "@desk/request-id";
import { useI18n } from "../i18n";
import { entryTitle, whyNow } from "../queue/around";
import type { Entry } from "../queue/order";
import { whyText } from "../queue/queue-view";

type Action = OutcomeRequest["action"];
interface Pending { input: OutcomeRequest; id: RequestId; draft?: Draft }
interface Draft { result?: string; note?: string; savedMinutes?: string; upkeepMinutes?: string }

export function useTrialDrafts() {
  const [store] = useState(() => {
    const drafts = new Map<string, Draft>();
    const listeners = new Set<() => void>();
    function notify() {
      for (const listener of listeners) listener();
    }
    return {
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
      get: (id: string) => drafts.get(id),
      change(id: string, fields: Draft) {
        drafts.set(id, { ...drafts.get(id), ...fields });
        notify();
      },
      saved(id: string, submitted?: Draft) {
        if (submitted && submitted === drafts.get(id)) {
          drafts.delete(id);
          notify();
        }
      },
      clearIfDenied(status: number) {
        if (status === 401 || status === 403) {
          drafts.clear();
          notify();
        }
      },
    };
  });
  return store;
}
type Submit = (action: Action) => void;
interface Props {
  client?: ReturnType<typeof outcomesClient>;
  children?: ReactNode;
  drafts: ReturnType<typeof useTrialDrafts>;
  items: readonly DeskItem[];
  queue: readonly Entry[];
  selected?: string;
  choose: (id: string) => void;
  openDay: (key: string) => void;
}
const client = outcomesClient((path, init) => fetch(path, init));
const catalog = portfolioClient((path, init) => fetch(path, init));
const choices = Object.keys(results) as OutcomeReview["result"][];

function field(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function TrialNow({ items, queue, openDay }: Pick<Props, "items" | "queue" | "openDay">) {
  const { t, tn } = useI18n();
  const today = items.filter(item => item.urgency === "today");
  const entries = new Map(queue.flatMap(entry => "item" in entry ? [[entry.item.key, entry] as const] : []));
  function row(key: string, entry?: Entry, item?: DeskItem) {
    const why = entry && whyNow(entry);
    const title = item?.title ?? (!entry || entry.type === "close" ? t("card.day.close")
      : entry.type === "round" ? tn("queue.then.round", entry.round.mails.length) : entryTitle(entry));
    return <li key={key}>
      <div><strong>{title}</strong><p>{why ? whyText(why, t) : item?.why.trim() ? item.why : t("trial.noReason")}</p></div>
      {entry ? <button type="button" className="btn" onClick={() => { openDay(entry.k); }}>{t("trial.open")}</button>
        : <small>{t("trial.outside")}</small>}
    </li>;
  }
  const first = queue.at(0);
  return <section className="trial-now">
    <h3>{t("trial.now")} <small>{t(today.length ? "trial.today" : "view.day")}</small></h3>
    {today.length ? <ul>{today.map(item => row(item.key, entries.get(item.key), item))}</ul>
      : first ? <ul>{row(first.k, first)}</ul> : <p>{t("trial.noItems")}</p>}
  </section>;
}

function AddOutcome({ submit, cancel }: { submit: Submit; cancel: () => void }) {
  const { t } = useI18n();
  const [goals, setGoals] = useState<RecordEntry[] | null>();
  const [invalid, warn] = useState(false);
  useEffect(() => {
    let live = true;
    void catalog.read().then(result => {
      if (live) setGoals(result.ok && result.data.coverage.goals === "ready"
        ? result.data.records.filter(row => row.kind === "goal") : null);
    });
    return () => { live = false; };
  }, []);
  return <form className="trial-form" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const goal = field(data, "goal"), title = field(data, "title");
    const trial = field(data, "trial"), criterion = field(data, "criterion");
    if (!goals?.some(row => row.id === goal) || !title || !trial || !criterion) { warn(true); return; }
    submit({ kind: "add", outcomes: [{ id: crypto.randomUUID(), goal, title, trial, criterion, provisional: true }] });
  }}>
    <h3>{t("trial.add")}</h3>
    {!goals?.length ? <p role="status">{t(goals === undefined ? "trial.loading" : "trial.noGoals")}</p> : <>
      <label>{t("portfolio.goal")}<select required name="goal" defaultValue="">
        <option value="" disabled>{t("trial.chooseGoal")}</option>
        {goals.map(goal => <option key={goal.id} value={goal.id}>{goal.id} · {goal.title}</option>)}
      </select></label>
      <label>{t("trial.title")}<input required name="title" maxLength={120} /></label>
      {(["trial", "criterion"] as const).map(key => <label key={key}>{t(`trial.${key}`)}
        <textarea name={key} rows={2} required maxLength={500} /></label>)}
      {invalid && <p role="alert">{t("trial.invalid")}</p>}
      <button className="btn" type="submit">{t("trial.create")}</button>
    </>}
    <button className="btn quiet" type="button" onClick={cancel}>{t("hierarchy.cancel")}</button>
  </form>;
}

function Review({ id, submit, drafts, saved }: Pick<Props, "drafts"> & { id: string; submit: Submit; saved: boolean }) {
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(id));
  const { t } = useI18n();
  const [invalid, warn] = useState(false);
  return <form className="trial-form" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const note = field(data, "note");
    const result = choices.find(choice => choice === data.get("result"));
    const minutes = (key: string) => field(data, key) === "" ? null : Number(field(data, key));
    if (!note || !result) { warn(true); return; }
    submit({ kind: "review", review: { outcome: id, result, note,
      savedMinutes: minutes("savedMinutes"), upkeepMinutes: minutes("upkeepMinutes") } });
  }}>
    {saved && !draft && <p role="status">{t("trial.saved")}</p>}
    <fieldset><legend>{t("trial.rate")}</legend>
      {choices.map(value => <label key={value}>
        <input required type="radio" name="result" value={value} checked={draft?.result === value}
          onChange={() => { drafts.change(id, { result: value }); }} /> {t(`trial.${value}`)}
      </label>)}
    </fieldset>
    <label>{t("trial.evidence")}<textarea required name="note" value={draft?.note ?? ""}
      onInput={event => { drafts.change(id, { note: event.currentTarget.value }); }} rows={3} maxLength={1000} placeholder={t("trial.observed")} /></label>
    <div className="trial-times">
      {(["savedMinutes", "upkeepMinutes"] as const).map(key =>
        <label key={key}>{t(`trial.${key}`)}<input name={key} type="number" value={draft?.[key] ?? ""}
          onInput={event => { drafts.change(id, { [key]: event.currentTarget.value }); }} min="0" max="1440" step="1" placeholder={t("trial.optional")} /></label>)}
    </div>
    <small>{t("trial.minutes")}</small>
    {invalid && <p role="alert">{t("trial.invalid")}</p>}
    <button className="btn" type="submit">{t("trial.save")}</button>
  </form>;
}

function History({ reviews }: { reviews: OutcomeReview[] }) {
  const { t, locale } = useI18n();
  return <section className="trial-history">
    <h3>{t("trial.recent")}</h3>
    {!reviews.length && <p>{t("trial.noReviews")}</p>}
    {reviews.map((row, index) => <article key={index}>
      <strong>{t(`trial.${row.result}`)}</strong> · <small>{new Date(row.at).toLocaleString(locale)}</small>
      <p>{row.note}</p>
      <small>{t("trial.savedMinutes")} · {row.savedMinutes ?? t("discovery.unknown")} · {t("trial.upkeepMinutes")} · {row.upkeepMinutes ?? t("discovery.unknown")}</small>
    </article>)}
  </section>;
}

export function Strategy({ client: api = client, selected, choose, items, queue, openDay, drafts, children }: Props) {
  const { t } = useI18n();
  const [data, show] = useState<OutcomeWorkspace>();
  const [adding, add] = useState(false);
  const [busy, wait] = useState(true);
  const [retry, retain] = useState<Pending>();
  const [failure, fail] = useState<"unavailable" | "conflict" | "invalid" | "uncertain">();
  const [tick, reload] = useState(0);
  useEffect(() => {
    let live = true;
    void api.read().then(result => {
      if (!live) return;
      if (result.ok) show(result.data);
      else { show(undefined); drafts.clearIfDenied(result.status); fail("unavailable"); }
      wait(false);
    });
    return () => { live = false; };
  }, [api, drafts, tick]);

  async function save({ input, id, draft }: Pending) {
    wait(true);
    fail(undefined);
    retain(undefined);
    const response = await api.submit(input, id);
    wait(false);
    if (!response.ok) {
      if (response.status === 409) fail("conflict");
      else if (response.status === 400) fail("invalid");
      else if (!response.status || response.status >= 500) { retain({ input, id, draft }); fail("uncertain"); }
      else { show(undefined); drafts.clearIfDenied(response.status); fail("unavailable"); }
      return;
    }
    show(response.data);
    if (input.action.kind === "add") { choose(input.action.outcomes[0].id); add(false); }
    else drafts.saved(input.action.review.outcome, draft);
  }
  const submit: Submit = action => {
    if (!data || busy || retry || failure === "conflict") return;
    const draft = action.kind === "review" ? drafts.get(action.review.outcome) : undefined;
    void save({ input: { approved: true, expectedVersion: data.version, action }, id: newRequestId(), draft });
  };
  const active = data?.outcomes.find(row => row.id === selected) ?? data?.outcomes.at(0);
  return <section className="strategy-trials" aria-busy={busy}>
    <div className="portfolio-head"><h2>{t("view.strategy")}</h2>
      {data && !adding && <button disabled={busy || !!retry || failure === "conflict"} type="button" className="btn" onClick={() => { add(true); }}>{t("trial.add")}</button>}
    </div>
    {children}
    <p>{t("trial.scope")}</p>
    {busy && <p role="status">{t("trial.loading")}</p>}
    {failure && <div role="alert"><p>{t(`trial.${failure}`)}</p>
      {retry && <button className="btn" onClick={() => { void save(retry); }}>{t("trial.retry")}</button>}
      {failure !== "invalid" && <button className="btn quiet" onClick={() => {
        wait(true); fail(undefined); retain(undefined); reload(n => n + 1);
      }}>{t("portfolio.reload")}</button>}
    </div>}
    {data && <fieldset className="trial-body" disabled={busy || !!retry || failure === "conflict"}>
      {adding ? <AddOutcome submit={submit} cancel={() => { add(false); fail(undefined); }} />
        : !active ? <p>{t("trial.empty")}</p> : <>
          <label>{t("trial.pick")}<select name="outcome" value={active.id} onChange={event => { choose(event.target.value); show({ ...data, receipt: undefined }); fail(undefined); }}>
            {data.outcomes.map(row => <option key={row.id} value={row.id}>{row.goal} · {row.title}</option>)}
          </select></label>
          <div className="trial-columns">
            <div>
              <section className="trial-instructions"><small>{active.goal} · {t("trial.provisional")}</small>
                <h3>{active.title}</h3>
                <h4>{t("trial.trial")}</h4><p>{active.trial}</p>
                <h4>{t("trial.criterion")}</h4><p>{active.criterion}</p>
              </section>
              <TrialNow items={items} queue={queue} openDay={key => { choose(active.id); openDay(key); }} />
            </div>
            <div>
              <Review key={active.id} drafts={drafts} id={active.id} submit={submit} saved={!!data.receipt && !busy && !failure} />
              <History reviews={data.reviews.filter(row => row.outcome === active.id)} />
            </div>
          </div>
        </>}
    </fieldset>}
  </section>;
}
