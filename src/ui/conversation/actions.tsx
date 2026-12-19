import { useEffect, useRef, useState } from "react";
import { newRequestId, type RequestId, type DeskClient } from "@desk/client";
import { DraftPreview } from "./draft-preview";
import { type SavedDraft, ready, targetId, validTargets, type Area, type Proposal, type Target, type TaskFields } from "@desk/conversation-actions";
import { useI18n } from "../i18n";

interface Exchange { client: DeskClient; id: string; entryId: string; title: string }

const taskLabels = {
  title: "exchange.title", area: "exchange.area", project: "exchange.project", note: "exchange.note", due: "exchange.due",
} as const;

function readableFields(fields: TaskFields | null | undefined): fields is TaskFields {
  return !!fields && typeof fields.title === "string" && typeof fields.area === "string" &&
    Object.entries(fields).every(([field, value]) => Object.hasOwn(taskLabels, field) && typeof value === "string");
}

function belongs(view: Proposal | undefined, id: string, entryId: string): view is Proposal {
  const task = view?.proposal;
  return task?.type === "balance-task" && task.conversationId === id && task.entryId === entryId &&
    readableFields(task.fields) && typeof view?.sentence === "string" &&
    typeof task.proposalId === "string" && /^[a-f0-9-]{36}$/.test(task.proposalId);
}

interface Submission {
  proposalId: string;
  fields: TaskFields;
  confirming: boolean;
}

function useExchangeAttempt() {
  const [proposalId] = useState(newRequestId);
  const [confirmationId] = useState(newRequestId);
  const [submission, setSubmission] = useState<Submission>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const requests = useRef(new Map<string, RequestId>());
  return { requests, proposalId, confirmationId, submission, setSubmission, busy, setBusy, lock };
}

type ExchangeAttempt = ReturnType<typeof useExchangeAttempt>;

function Task({ client, id, entryId, title, pending, attempt }: Exchange & { pending?: Proposal; attempt: ExchangeAttempt }) {
  const { t } = useI18n();
  const api = client.conversations;
  const [areas, setAreas] = useState<Area[]>([]);
  const { submission, setSubmission, busy, setBusy, proposalId, confirmationId, lock } = attempt;
  const submitted = submission !== undefined;
  const [area, setArea] = useState(submission?.fields.area ?? "");
  const [name, setName] = useState(submission?.fields.title ?? title);
  const [view, setView] = useState(pending);
  const [error, setError] = useState("");

  useEffect(() => {
    if (view) return;
    let active = true;
    const isActive = () => active;
    void (async () => {
      const result = await api.areas();
      if (!isActive()) return;
      if (!result.ok) { setError(result.message ?? t("exchange.unavailable")); return; }
      let choices: Area[] = [];
      if (result.data?.enabled) choices = result.data.areas;
      else if (result.data?.enabled === false) {
        const desk = await client.desk();
        if (desk.ok && desk.data.myDay && Array.isArray(desk.data.areas)) choices = desk.data.areas.map(row => ({ ref: row.id, label: row.label }));
      }
      if (!isActive()) return;
      if (!Array.isArray(choices) || !choices.length || choices.some(row => !row.ref || typeof row.label !== "string")) { setError(t("exchange.unavailable")); return; }
      setAreas(choices);
    })();
    return () => { active = false; };
  }, [api, client, t, view]);
  const canConfirm = view?.feedback === "proposed" && ready(view.capability) && view.refusal === null &&
    Array.isArray(view.missing) && view.missing.length === 0 && Number.isInteger(view.proposal.revision) && view.proposal.revision > 0 &&
    /^[a-f0-9]{64}$/.test(view.digest) && !!view.proposal.fields.area && !!view.proposal.fields.title;
  const canPropose = !!name.trim() && areas.some(item => item.ref === area);
  async function submit() {
    if (lock.current || (view ? !canConfirm : !canPropose)) return;
    lock.current = true;
    setBusy(true);
    const fields = view?.proposal.fields ?? { title: name.trim(), area };
    setSubmission({ proposalId: view?.proposal.proposalId ?? proposalId, fields, confirming: !!view });
    setError("");
    const result = view
      ? await api.confirm(id, view.proposal.proposalId, view.proposal.revision, view.digest, confirmationId)
      : await api.propose(id, entryId, fields, proposalId);
    setBusy(false);
    lock.current = false;
    if (!result.ok) {
      setError(result.message ?? t("exchange.unconfirmed"));
      return;
    }
    const next = result.data?.proposal;
    if (!belongs(next, id, entryId) || next.proposal.proposalId !== (view?.proposal.proposalId ?? proposalId)) {
      setError(t("exchange.unconfirmed"));
      return;
    }
    setView(next);
  }
  return <div className="exchange-task">
    {!view && <>
      <label>{t("exchange.title")}<input value={name} maxLength={20000} disabled={submitted} onChange={e => { setName(e.target.value); }} /></label>
      <label>{t("exchange.area")}<select value={area} disabled={submitted} onChange={e => { setArea(e.target.value); }}>
        <option value="">{t("exchange.choose")}</option>
        {areas.map(item => <option key={item.ref} value={item.ref}>{item.label}</option>)}
      </select></label>
      <p>{t("exchange.permission")}</p>
      <button type="button" className="btn" disabled={busy || !canPropose} onClick={() => { void submit(); }}>{t("exchange.propose")}</button>
    </>}
    {view && <>
      <p>{view.sentence}</p>
      <dl>{(Object.keys(taskLabels) as (keyof TaskFields)[]).map(field => view.proposal.fields[field] &&
        <div key={field}><dt>{t(taskLabels[field])}</dt><dd>{view.proposal.fields[field]}</dd></div>)}</dl>
      {canConfirm ? <button type="button" className="btn pri" disabled={busy} onClick={() => { void submit(); }}>{t("exchange.confirm")}</button>
        : <p role="status">{view.refusal ?? t(view.feedback === "created" ? "exchange.created" : view.feedback === "accepted" ? "exchange.accepted" : "exchange.unconfirmed")}</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function Make({ client, id, entryId, targets, requests }: Exchange & { targets: Target[]; requests: ExchangeAttempt["requests"] }) {
  const { t } = useI18n();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<SavedDraft>();
  const [choices, setChoices] = useState<{ draftId: string; updatedAt: string }[]>([]);
  const lock = useRef(false);
  const selected = targets.find(item => targetId(item) === key);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  async function make(selectDraftId?: string) {
    if (lock.current || !selected || done) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const fresh = await client.conversations.targets();
      if (!active.current) return;
      if (!fresh.ok || !validTargets(fresh.data?.targets) || !fresh.data.targets.some(item => targetId(item) === key && item.label === selected.label)) {
        setError((!fresh.ok ? fresh.message : null) ?? t("exchange.unavailable"));
        return;
      }
      const action = JSON.stringify([key, selectDraftId]);
      const request = requests.current.get(action) ?? newRequestId();
      requests.current.set(action, request);
      const result = await client.conversations.make(id, entryId, selected, request, selectDraftId);
      if (!result.ok) { setError(result.message ?? t("exchange.unconfirmed")); return; }
      const reply = result.data;
      if (reply?.kind === "select" && Array.isArray(reply.candidates) && reply.candidates.length) setChoices(reply.candidates);
      else if (reply?.kind === "draft" && reply.view?.draft?.connectionId === selected.connectionId && reply.view.draft.capabilityId === selected.capabilityId &&
        reply.view.draft.conversationId === id && reply.view.draft.entryId === entryId && reply.view.draft.draftId &&
        (!selectDraftId || reply.view.draft.draftId === selectDraftId)) {
        setChoices([]);
        setDone(reply);
      } else setError(t("exchange.unconfirmed"));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return <>
    <label>{t("exchange.target")}<select value={key} disabled={busy} onChange={e => {
      setKey(e.target.value); setChoices([]); setDone(undefined); setError("");
    }}>
      <option value="">{t("exchange.choose")}</option>
      {targets.map(item => <option key={targetId(item)} value={targetId(item)}>{item.label}</option>)}
    </select></label>
    <button className="btn" type="button" disabled={busy || !selected || !!done || !!choices.length} onClick={() => { void make(); }}>{t("exchange.make")}</button>
    <span className="faint">{t("exchange.draftOnly")}</span>
    {choices.map(item => <button key={item.draftId} className="btn" type="button" disabled={busy} onClick={() => { void make(item.draftId); }}>{t("exchange.reopen", { at: item.updatedAt })}</button>)}
    {done && <>
      <span role="status">{t(done.reopened ? "exchange.opened" : "exchange.saved")}</span>
      <DraftPreview result={done} />
    </>}
    {error && <span role="alert">{error}</span>}
  </>;
}

export function ExchangeActions({ enabled, ...props }: Exchange & { enabled: boolean }) {
  const attempt = useExchangeAttempt();
  return enabled ? <AvailableActions {...props} attempt={attempt} /> : null;
}

function AvailableActions({ attempt, ...props }: Exchange & { attempt: ExchangeAttempt }) {
  const { client, id, entryId } = props;
  const { t } = useI18n();
  const [allowed, setAllowed] = useState(false);
  const [pending, setPending] = useState<Proposal>();
  const [initial] = useState(attempt.submission);
  const [open, setOpen] = useState<boolean | undefined>(initial ? true : undefined);
  const [targets, setTargets] = useState<Target[]>([]);
  const [draftNotice, setDraftNotice] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const state = { active: true };
    const api = client.conversations;
    void Promise.all([api.capabilities(), api.proposals(id)]).then(([caps, history]) => {
      if (!state.active) return;
      if (!caps.ok || !history.ok) {
        setNotice(!caps.ok ? caps.message ?? "" : !history.ok ? history.message ?? "" : "");
        return;
      }
      if (!Array.isArray(caps.data?.types) || !Array.isArray(history.data?.proposals)) return;
      const capability = caps.data.types.find(item => item.type === "balance-task");
      setAllowed(ready(capability));
      if (!ready(capability)) setNotice(capability?.reason ?? "");
      const existing = history.data.proposals.find(row => belongs(row, id, entryId) &&
        (initial ? row.proposal.proposalId === initial.proposalId : row.feedback === "proposed"));
      if (!existing && initial?.confirming) {
        setAllowed(false);
        setNotice(t("exchange.unconfirmed"));
      }
      setPending(existing);
    });
    void api.targets().then(result => {
      if (!state.active) return;
      if (result.ok && validTargets(result.data?.targets)) {
        setTargets(result.data.targets);
        if (!result.data.targets.length) setDraftNotice(t("exchange.none"));
      } else if (!result.ok && result.message) setDraftNotice(result.message);
    });
    return () => { state.active = false; };
  }, [client, id, entryId, initial, t]);
  if (!allowed && !targets.length && !notice && !draftNotice) return null;
  return <section className="exchange-actions" aria-label={t("exchange.group")}>
    {allowed && <button className="btn" type="button" aria-expanded={open ?? false} onClick={() => { setOpen(!open); }}>{t("exchange.task")}</button>}
    {!!targets.length && <Make {...props} targets={targets} requests={attempt.requests} />}
    {draftNotice && <span className="faint" role="status">{draftNotice}</span>}
    {notice && <p role="alert">{notice}</p>}
    {allowed && open !== undefined && <div hidden={!open}><Task {...props} pending={pending} attempt={attempt} /></div>}
  </section>;
}
