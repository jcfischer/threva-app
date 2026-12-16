import { useEffect, useState, type SubmitEvent } from "react";
import type { DeskClient } from "@desk/client";
import { issueRepository, scores, type OutcomeTrendRequest, type OutcomeTrendWorkspace } from "@desk/outcome-trend";
import { safeHref } from "@desk/safe-link";
import { useDeskAct } from "../act/use-act";
import { useI18n } from "../i18n";

type Action = OutcomeTrendRequest["action"];
type Opening = OutcomeTrendWorkspace["trend"]["openings"][number];
type WriteAction = Exclude<Action, { kind: "open" }>;
type Submit = (action: WriteAction) => void;
const choices = Object.keys(scores) as Opening["score"][];

function ScoreOpening({ opening, submit }: { opening: Opening; submit?: Submit }) {
  const { t, time, number } = useI18n();
  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const score = choices.find(value => value === data.get("score"));
    if (!score || !submit) return;
    const minutes = data.get("minutes");
    submit({
      kind: "score", openingId: opening.id, score,
      upkeepMinutes: minutes === "" ? null : Number(minutes),
      unsupportedClaim: data.has("unsupported"),
    });
  }
  const label = <>
    <time dateTime={new Date(opening.at).toISOString()}>{time(new Date(opening.at))}</time>
    {" · "}{t(`trend.${opening.score}`)}{" · "}
    {t("trend.openingUpkeep", { minutes: opening.upkeepMinutes === null ? t("trend.unknown") : number(opening.upkeepMinutes) })}
  </>;
  if (!submit) return <p>{label}</p>;
  return <details>
    <summary>{label}</summary>
    <form className="trial-form" onSubmit={save}>
      <label>{t("trend.score")}
        <select name="score" defaultValue={opening.score}>
          {choices.map(value => <option key={value} value={value}>{t(`trend.${value}`)}</option>)}
        </select>
      </label>
      <label>{t("trend.upkeep")}
        <input type="number" name="minutes" min={0} max={1440} step={1} defaultValue={opening.upkeepMinutes ?? ""} />
      </label>
      <label className="trend-claim"><input type="checkbox" name="unsupported" defaultChecked={opening.unsupportedClaim} /> {t("trend.unsupported")}</label>
      <button className="btn" type="submit">{t("trend.saveScore")}</button>
    </form>
  </details>;
}

function Counterevidence({ data, submit }: { data: OutcomeTrendWorkspace; submit: Submit }) {
  const { t } = useI18n();
  const rows = data.trend.counterevidence;
  return <section className="trial-history">
    <h4>{t("trend.issues")}</h4>
    {rows.length === 0 ? <p>{t("trend.noIssues")}</p> : <ul>
      {rows.map(({ repository, number }) => {
        const href = safeHref(`https://github.com/${repository}/issues/${number}`);
        const label = `${repository}#${number}`;
        return <li key={label}>{href ? <a href={href} target="_blank" rel="noreferrer">{label}</a> : label}</li>;
      })}
    </ul>}
    {data.canRecord && <form className="trial-form" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const repository = form.get("repository");
      const number = Number(form.get("number"));
      if (typeof repository !== "string" || !Number.isSafeInteger(number) || number < 1) return;
      submit({ kind: "counterevidence", repository, number, day: data.day });
    }}>
      <label>{t("trend.repository")}
        <input name="repository" required pattern={issueRepository.source} maxLength={140} />
      </label>
      <label>{t("trend.issueNumber")}<input type="number" name="number" required min={1} step={1} /></label>
      <button className="btn" type="submit">{t("trend.addIssue")}</button>
    </form>}
  </section>;
}

function TrendSummary({ data }: { data: OutcomeTrendWorkspace }) {
  const { t, number } = useI18n();
  const { trend } = data;
  const value = (count: number | null) => count === null ? t("trend.unknown") : number(count);
  return <>
    <p><time dateTime={data.day}>{data.day}</time> · {trend.goal} · {t(`trend.${trend.maturity}`)}</p>
    <p>{t("trend.criterion")}</p>
    <p>{t("trend.advanceRule")}</p>
    <dl className="trend-values">
      {(["helped", "missed", "unknown", "upkeepMinutes"] as const).map(key => <div key={key}>
        <dt>{t(`trend.${key}`)}</dt>
        <dd>{value(trend[key])}</dd>
      </div>)}
    </dl>
  </>;
}

type Failure = "unavailable" | "conflict" | "invalid" | "uncertain";

export function OutcomeTrend({ client, pendingOpening, unconfirmedOpening = false }: {
  client: DeskClient["trend"]; pendingOpening: Promise<void>; unconfirmedOpening?: boolean;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<OutcomeTrendWorkspace>();
  const [failure, setFailure] = useState<Failure>();
  const [retry, setRetry] = useState<OutcomeTrendRequest>();
  const [reload, setReload] = useState(0);
  const { act, busy, isInFlight } = useDeskAct();
  useEffect(() => {
    let alive = true;
    void pendingOpening.then(() => client.read()).then(result => {
      if (!alive) return;
      if (result.ok) setData(result.data);
      else setFailure("unavailable");
    });
    return () => { alive = false; };
  }, [client, pendingOpening, reload]);

  async function save(input: OutcomeTrendRequest) {
    if (isInFlight()) return;
    setFailure(undefined);
    const result = await act(input, requestId => client.write(input, requestId));
    setRetry(undefined);
    if (result.ok) setData(result.data);
    else if (result.status === 409) setFailure("conflict");
    else if (result.status === 400) setFailure("invalid");
    else if (result.status === 0 || result.status >= 500) {
      setRetry(input);
      setFailure("uncertain");
    } else {
      setFailure("unavailable");
      setData(undefined);
    }
  }

  function refresh() {
    setData(undefined);
    setRetry(undefined);
    setFailure(undefined);
    setReload(current => current + 1);
  }

  const submit: Submit = action => {
    if (data?.canRecord && !busy && !retry && failure !== "conflict") {
      void save({ approved: true, expectedVersion: data.version, action });
    }
  };
  const proposal = data?.trend.proposal;
  return <section className="strategy-trials outcome-trend" aria-label={t("trend.title")} aria-busy={busy}>
    <h3>{t("trend.title")}</h3>
    {unconfirmedOpening && <p role="status">{t("trend.openingUnconfirmed")}</p>}
    {!data && !failure && <p role="status">{t("trend.loading")}</p>}
    {failure && <div role="alert"><p>{t(failure === "uncertain" ? "trial.uncertain" : `trend.${failure}`)}</p>
      {retry && <button type="button" className="btn" disabled={busy} onClick={() => { void save(retry); }}>{t("trial.retry")}</button>}
      {failure !== "invalid" && <button type="button" className="btn quiet" disabled={busy} onClick={refresh}>{t("portfolio.reload")}</button>}
    </div>}
    {data && <fieldset className="trial-body" disabled={busy || !!retry || failure === "conflict"}>
      <TrendSummary data={data} />
      {!data.canRecord && <p>{t("trend.readOnly")}</p>}
      {proposal && <div className="trial-instructions">
        <p>{t(`trend.proposal.${proposal.target}`)}</p>
        {data.canRecord && <button type="button" className="btn" onClick={() => { submit({ kind: "confirm", proposalId: proposal.id }); }}>
          {t(`trend.confirm.${proposal.target}`)}
        </button>}
      </div>}
      <div className="trial-columns">
        <section className="trial-history">
          <h4>{t("trend.openings")}</h4>
          {data.trend.openings.length === 0 ? <p>{t("trend.noOpenings")}</p> :
            data.trend.openings.map(opening => <ScoreOpening key={opening.id} opening={opening} submit={data.canRecord ? submit : undefined} />)}
        </section>
        <Counterevidence data={data} submit={submit} />
      </div>
    </fieldset>}
  </section>;
}
