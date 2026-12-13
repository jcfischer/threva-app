import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { newRequestId, type DeskClient } from "@desk/client";
import type { SafeHref } from "@desk/safe-link";
import type { AreaShare, MyDayOutline, OutlineCommand, OutlineRow } from "@desk/types";
import { useI18n } from "../i18n";
import { destinations, dropMove, moveTo, pathTo, stepMove, type Move } from "./moves";
import { detailsOf, keepPlace, keptPlace, NoteSaver, pageLine, type NoteNotice, type PlaceStore } from "./note";
import { AssistantNotes } from "./assistant";
import { liftSelection } from "./lift";
import { titleParts } from "./links";
import { POLL_MS } from "../queue/use-desk";
import { OpenTasks } from "./open-tasks";
import { NotePage } from "./page";
import { ThreadPage } from "./thread-page";
import { TimeMargin, TimeSection, type SaveTime } from "./time-popover";
import { timeDetails } from "./time-edit";
import { projectRowState, relativeDay, rowCounts, rowState, rowTime } from "./time";
import { Markdown } from "../markdown";
import { SourceLink, SourceMark, sourceName, type External } from "../source-mark";

const inMemory = (): PlaceStore => {
  const kept = new Map<string, string>();
  return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); }, removeItem: key => { kept.delete(key); } };
};

const placeStore = (): PlaceStore => {
  try {
    return typeof localStorage === "undefined" ? inMemory() : localStorage;
  } catch {
    return inMemory();
  }
};

const everyRow = (row: OutlineRow): OutlineRow[] => [row, ...row.children.flatMap(everyRow)];

function TitleLink({ href, text, className }: { href: SafeHref; text: string; className?: string }) {
  return <a className={className} href={href} target="_blank" rel="noreferrer">{text}</a>;
}

function OutlineTitle({ title, openLabel, onOpen, external }: { title: string; openLabel: string; onOpen: () => void; external?: External }) {
  const parts = titleParts(title);
  if (external) return <span className="outline-title">
    <button type="button" className="linkq" onClick={onOpen}>{title}</button><SourceMark external={external} /><SourceLink external={external} />
  </span>;
  if (!parts.some(part => part.href)) return <button type="button" className="linkq outline-title" onClick={onOpen}>{title}</button>;
  let first = true;
  return <span className="outline-title">
    {parts.map((part, index) => {
      if (part.href) return <TitleLink key={index} className="outline-link" href={part.href} text={part.text} />;
      if (!part.text.trim()) return part.text;
      const stop = first;
      first = false;
      return <button key={index} type="button" className="linkq" tabIndex={stop ? undefined : -1} onClick={onOpen}>{part.text}</button>;
    })}
    {first && <>{" "}<button type="button" className="btn quiet" onClick={onOpen}>{openLabel}</button></>}
  </span>;
}

export function EverythingView({ client, active = true, initialDay = null, openRow: requestedRow, shares = [], assistantName, onChange = () => {}, onOpenDesk }: {
  client: DeskClient;
  active?: boolean;
  initialDay?: MyDayOutline | null;
  openRow?: { id: string; request: number } | null;
  shares?: readonly AreaShare[];
  assistantName?: string;
  onChange?: () => void;
  onOpenDesk?: (slug: string) => void;
}) {
  const i18n = useI18n();
  const { t, tn } = i18n;
  const [day, setDay] = useState(initialDay);
  const [listing, setListing] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const showingList = listing && !detail;
  const [at, setAt] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const readVersion = useRef(0);
  const pendingRead = useRef<number | null>(null);
  const dragging = useRef<{ id: string; day: MyDayOutline } | null>(null);
  const [drop, setDrop] = useState<{ id: string; zone: "before" | "after" | "into" } | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<NoteNotice | null>(null);
  const [store] = useState(placeStore);
  const [assistantNotes] = useState(() => new AssistantNotes(store));
  const outline = useRef<MyDayOutline | null>(initialDay);
  const latest = useRef({ client, onChange, t });
  const [saver] = useState(() => new NoteSaver({
    save: async (row, note, revision, date) => {
      const result = await latest.current.client.myDay.change(date, { op: "outline-edit", revision, id: row.id, details: detailsOf(row, date, note), yes: false }, newRequestId());
      if (!result.ok) return { ok: false, message: result.message ?? latest.current.t("error.network") };
      setDay(result.data.view);
      latest.current.onChange();
      return { ok: true, revision: result.data.view.revision };
    },
    reload: async () => {
      const newest = await latest.current.client.myDay();
      if (!newest.ok) return null;
      setDay(newest.data);
      return newest.data.revision;
    },
    row: id => {
      const root = outline.current?.outline;
      return root ? pathTo(root, id)?.at(-1) ?? null : null;
    },
    date: () => outline.current?.date ?? "",
    revision: () => outline.current?.revision ?? 0,
    notice: setNotice,
  }));

  useEffect(() => {
    latest.current = { client, onChange, t };
  }, [client, onChange, t]);

  useEffect(() => {
    outline.current = day;
    if (day) saver.setRevision(day.revision);
  }, [day, saver]);

  useEffect(() => {
    if (!day) return;
    for (const row of everyRow(day.outline)) saver.adopt(row.id, row.note ?? "");
    setTexts(previous => {
      const next = { ...previous };
      let changed = false;
      for (const id of Object.keys(next)) {
        if (saver.holding(id)) continue;
        delete next[id];
        changed = true;
      }
      return changed ? next : previous;
    });
  }, [day, saver]);

  const retry = useCallback(async () => {
    if (writing.current) return;
    const version = ++readVersion.current;
    pendingRead.current = version;
    const result = await client.myDay().finally(() => {
      if (pendingRead.current === version) pendingRead.current = null;
    });
    if (version !== readVersion.current) return;
    if (result.ok) {
      const previous = outline.current;
      if (previous?.date === result.data.date && previous.revision > result.data.revision) {
        setError(t("everything.stale"));
        return;
      }
      setDay(result.data);
      setError(null);
    } else setError(result.message ?? t("error.network"));
  }, [client, t]);

  useEffect(() => {
    if (!active || initialDay) return;
    void retry();
    return () => { ++readVersion.current; };
  }, [active, initialDay, retry]);

  useEffect(() => {
    if (!active || initialDay || !showingList) return;
    const timer = setInterval(() => {
      if (pendingRead.current !== readVersion.current) void retry();
    }, POLL_MS);
    return () => { clearInterval(timer); };
  }, [active, initialDay, retry, showingList]);

  const change = async (snapshot: MyDayOutline, command: OutlineCommand): Promise<boolean> => {
    if (writing.current) return false;
    writing.current = true;
    ++readVersion.current;
    setBusy(true);
    setError(null);
    try {
      const result = await client.myDay.change(snapshot.date, command, newRequestId());
      if (result.ok) {
        setDay(result.data.view);
        onChange();
        return true;
      }
      setError(result.message ?? t("error.network"));
      const latest = await client.myDay();
      if (latest.ok) setDay(latest.data);
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  const saveTime = (row: OutlineRow): SaveTime => async draft => {
    if (writing.current) return t("error.network");
    await saver.flush();
    const snapshot = outline.current;
    if (!snapshot) return t("error.network");
    writing.current = true;
    ++readVersion.current;
    try {
      const result = await client.myDay.change(snapshot.date, { op: "outline-edit", revision: saver.revision, id: row.id, details: timeDetails(row, snapshot.date, draft, row.id in texts ? texts[row.id] : row.note ?? ""), yes: false }, newRequestId());
      if (result.ok) {
        setDay(result.data.view);
        onChange();
        return null;
      }
      const newest = await client.myDay();
      if (newest.ok) setDay(newest.data);
      return result.message ?? t("error.network");
    } finally {
      writing.current = false;
    }
  };

  const openRow = useCallback((id: string, fromList = false) => {
    void saver.flush();
    if (fromList) setDetail(id);
    else setAt(id);
  }, [saver]);

  useEffect(() => {
    if (requestedRow) {
      setListing(false);
      openRow(requestedRow.id);
    }
  }, [requestedRow, openRow]);

  if (!day) return <section aria-label={t("everything.label")}><p role={error ? "alert" : "status"}>{error ?? t("everything.loading")}</p>{error && <button type="button" className="btn" onClick={() => { void retry(); }}>{t("everything.reload")}</button>}</section>;
  if (day.studioProjects?.some(project => project.state === undefined)) return <section aria-label={t("everything.label")}><p role="alert">{t("thread.mappingMissing")}</p></section>;
  const root = day.outline;
  const selected = listing ? detail : at;
  const path = (selected && pathTo(root, selected)) || [root];
  const switchView = (list: boolean) => {
    void saver.flush();
    if (list && !showingList && active && !initialDay) void retry();
    setListing(list);
    setDetail(null);
  };
  const controls = <div className="row">
    <div className="seg" role="group" aria-label={t("everything.label")}>
      <button type="button" aria-pressed={!listing} onClick={() => { switchView(false); }}>{t("everything.tree")}</button>
      <button type="button" aria-pressed={showingList} onClick={() => { switchView(true); }}>{t("everything.tasks")}</button>
    </div>
    {showingList && <button type="button" className="btn quiet" onClick={() => { void retry(); }}>{t("everything.reload")}</button>}
  </div>;
  if (showingList) return <section className="everything" aria-label={t("everything.label")}>
    {controls}
    {error && <p role="alert">{t("everything.stale")}</p>}
    <OpenTasks day={day} stale={!!error} onOpen={setDetail} />
  </section>;
  const current = path.at(-1)!;
  const parents = path.slice(0, -1);
  const isArea = (id: string) => root.children.some(row => row.id === id);
  const studioIds = new Set([...(day.studioProjects ?? []).map(project => project.id), ...(day.studioTasks ?? []).map(task => task.id)]);
  const studioOwned = (id: string) => studioIds.has(id);
  const projectOf = (id: string) => day.studioProjects?.find(project => project.id === id);
  const currentProject = projectOf(current.id);
  const stateOf = (row: OutlineRow) => {
    const project = projectOf(row.id);
    return project ? projectRowState(project) : rowState(row, day.date).state;
  };
  const name = assistantName || t("studio.assistant");
  const draft = drafts[current.id] ?? "";
  const share = shares.find(area => area.areaId === current.id);
  const move = (id: string, target: Move | null, snapshot = day) => {
    if (target) void change(snapshot, { op: "outline-move", revision: snapshot.revision, id, ...target });
  };
  const dropOn = (event: DragEvent, row: OutlineRow, ancestor = false, commit = false) => {
    event.stopPropagation();
    const source = dragging.current;
    if (!source || busy) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / (rect.height || 1);
    const zone = ancestor || isArea(row.id) ? "into" : fraction < 0.28 ? "before" : fraction > 0.72 ? "after" : "into";
    const target = dropMove(source.day.outline, source.id, row.id, zone);
    if (!target) { setDrop(null); return; }
    event.preventDefault();
    if (commit) {
      move(source.id, target, source.day);
      dragging.current = null;
      setDrop(null);
    } else {
      event.dataTransfer.dropEffect = "move";
      setDrop(previous => previous?.id === row.id && previous.zone === zone ? previous : { id: row.id, zone });
    }
  };
  const summary = (row: OutlineRow) => {
    const counts = row.children.length ? rowCounts(row, day.date, day.studioProjects) : { open: 0, later: 0, back: undefined };
    return <span className="faint">{counts.open ? tn("everything.openCount", counts.open) : t("everything.nothingOpen")}{counts.later > 0 && ` · ${counts.back ? tn("everything.laterBack", counts.later, { date: relativeDay(counts.back, day.date, i18n) }) : tn("everything.laterCount", counts.later)}`}</span>;
  };
  const line = (row: OutlineRow) => {
    const area = isArea(row.id);
    const project = projectOf(row.id);
    const time = rowTime(row, day.date, i18n);
    const options = area ? [] : destinations(root, row.id);
    return <div key={row.id} className={`vrow outline-row${!area && stateOf(row) !== "open" ? " outline-grey" : ""}`} data-row={row.id} data-zone={drop?.id === row.id ? drop.zone : undefined}
      draggable={!area && !busy}
      onDragStart={event => { dragging.current = { id: row.id, day }; event.dataTransfer.setData("text/plain", row.id); event.dataTransfer.effectAllowed = "move"; }}
      onDragEnd={() => { dragging.current = null; setDrop(null); }}
      onDragOver={event => { dropOn(event, row); }} onDrop={event => { dropOn(event, row, false, true); }}>
      {area ? <span /> : <details className="outline-menu">
        <summary className="hd" aria-label={t("everything.moveRow", { title: row.title })}>⠿</summary>
        <div className="outline-menu-body">
          {(["up", "down", "out"] as const).map(direction => <button type="button" className="btn quiet" key={direction} disabled={busy || !stepMove(root, row.id, direction)} onClick={() => { move(row.id, stepMove(root, row.id, direction)); }}>{t(`everything.${direction}`)}</button>)}
          <label>{t("everything.into")}<select disabled={busy} value="" onChange={event => {
            const target = pathTo(root, event.target.value)?.at(-1);
            if (target) move(row.id, moveTo(root, row.id, target.id, target.children.length));
          }}><option value="">{t("everything.chooseParent")}</option>{options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
          {!project && <button type="button" className="btn quiet" disabled={busy} onClick={() => {
            if (window.confirm(t("everything.removeConfirm", { title: row.title }))) void change(day, { op: "outline-remove", revision: day.revision, id: row.id, confirm: true });
          }}>{t("everything.remove")}</button>}
        </div>
      </details>}
      <OutlineTitle title={row.title} openLabel={t("everything.openRow")} onOpen={() => { openRow(row.id, listing); }} external={row.external} />
      {project ? <span className="faint">{t("thread.with", { name })}{project.openNotes !== null && ` · ${tn("thread.openNotes", project.openNotes)}`}</span> : area || row.children.length ? summary(row) : <span className="outline-margin"><TimeMargin row={row} margin={time.margin} className={time.warning ? "outline-warning" : "faint"} onSave={saveTime(row)} /></span>}
      <span className="outline-page">{project ? project.state === "parked" ? t("thread.putAway") : "" : pageLine(row.note, i18n)}</span>
      {!area && !project && <button type="button" className="btn quiet" disabled={busy} onClick={() => { void change(day, { op: row.done ? "outline-reopen" : "outline-complete", revision: day.revision, id: row.id, confirm: true }); }}>{t(row.done ? "everything.reopen" : "everything.done")}</button>}
    </div>;
  };
  const done = current.children.filter(row => !isArea(row.id) && stateOf(row) === "done");
  const open = current.children.filter(row => !done.includes(row));
  const pageText = texts[current.id] ?? current.note ?? "";
  const clean = !saver.holding(current.id);
  const hasPage = current.id !== root.id && !studioOwned(current.id);
  const inbox = current.id === root.id ? day.inbox ?? [] : [];
  const body = <div className="cur">
    <h2>{titleParts(current.title).map((part, index) => part.href ? <TitleLink key={index} href={part.href} text={part.text} /> : part.text)}</h2>
    {isArea(current.id) && <div className="stack">
      <span className="faint">{t("everything.importance", { value: current.weight })}</span>
      {share ? <><div className="balbar" aria-hidden="true"><i style={{ width: `${Math.round(share.actualShare * 100)}%` }} /><b style={{ left: `${Math.round(share.targetShare * 100)}%` }} /></div><span className="faint">{t("everything.share", { actual: Math.round(share.actualShare * 100), target: Math.round(share.targetShare * 100) })}</span></> : <span className="faint">{t("everything.shareUnavailable")}</span>}
    </div>}
    {current.external && <p className="source-line"><SourceMark external={current.external} /><SourceLink external={current.external} /></p>}
    {hasPage && <TimeSection key={`time-${current.id}`} row={current} onSave={saveTime(current)} />}
    {hasPage && current.external && <section className="source-note" aria-label={t("note.label", { title: current.title })}>
      {current.note?.trim() ? <Markdown text={current.note} /> : null}
      <p className="faint">{t("source.noteSetIn", { source: sourceName(current.external) })}</p>
    </section>}
    {hasPage && !current.external && <NotePage key={current.id} row={current} text={pageText}
      place={keptPlace(store, current.id, pageText.length)}
      notice={notice?.row === current.id ? notice : null}
      clean={clean}
      client={client}
      notes={assistantNotes}
      assistantName={assistantName}
      onType={text => {
        setTexts(previous => ({ ...previous, [current.id]: text }));
        setNotice(previous => previous?.row === current.id && previous.state !== "refused" ? null : previous);
        saver.type(current.id, text);
      }}
      onLift={async ({ page, from, to }) => {
        const parent = current;
        if (writing.current) return { state: "refused", message: t("error.network") };
        await saver.flush();
        writing.current = true;
        ++readVersion.current;
        try {
          const outcome = await liftSelection({ client, date: day.date, revision: saver.revision, parent, page, from, to, fallback: t("error.network") });
          if (outcome.state === "refused") setNotice({ row: parent.id, state: "refused", message: outcome.message });
          if (outcome.state === "lifted" || outcome.state === "kept") {
            setDay(outcome.view);
            onChange();
            setNotice(outcome.state === "lifted" ? { row: parent.id, state: "lifted", message: outcome.title } : { row: parent.id, state: "refused", message: outcome.message });
          }
          return outcome;
        } finally {
          writing.current = false;
        }
      }}
      onLeave={(text, at) => { keepPlace(store, current.id, at); setTexts(previous => ({ ...previous, [current.id]: text })); saver.leave(current.id, text); }} />}
    {currentProject && <ThreadPage key={current.id} client={client} project={currentProject} assistantName={assistantName} active={active} onDesk={onOpenDesk && (() => { onOpenDesk(currentProject.slug); })} onChange={() => { void retry(); onChange(); }} />}
    {inbox.length > 0 && <section aria-label={t("everything.inbox")}>
      <h3>{t("everything.inbox")}</h3>
      <p className="faint">{t("everything.inboxHint")}</p>
      {inbox.map(row => <div key={row.id} className="vrow" data-row={row.id}>
        <span>{row.title}</span>
        <label>{t("everything.fileInto")} <select disabled={busy} value="" onChange={event => {
          const parent = event.target.value;
          if (parent) void change(day, { op: "outline-file", revision: day.revision, id: row.id, parent });
        }}><option value="">{t("everything.chooseParent")}</option>{destinations(root, row.id).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
        <button type="button" className="btn quiet" disabled={busy} onClick={() => {
          if (window.confirm(t("everything.removeConfirm", { title: row.title }))) void change(day, { op: "outline-remove", revision: day.revision, id: row.id, confirm: true });
        }}>{t("everything.remove")}</button>
      </div>)}
    </section>}
    <div>{open.map(line)}{!open.length && <p className="muted">{t("everything.empty")}</p>}</div>
    {done.length > 0 && <details className="outline-done"><summary>{tn("everything.doneCount", done.length)}</summary>{done.map(line)}</details>}
    {current.id !== root.id && !currentProject && <form className="outline-add" onSubmit={event => {
      event.preventDefault();
      const title = draft.trim();
      const parent = current.id;
      if (title) void change(day, { op: "outline-add", revision: day.revision, parent, title }).then(saved => {
        if (saved) setDrafts(previous => ({ ...previous, [parent]: "" }));
      });
    }}>
      <label>{t("everything.addTo", { title: current.title })}<input type="text" maxLength={300} value={draft} disabled={busy} placeholder={t("everything.addPlaceholder")} onInput={event => { const text = event.currentTarget.value; setDrafts(previous => ({ ...previous, [current.id]: text })); }} /></label>
      <button type="submit" className="btn" disabled={busy || !draft.trim()}>{t("everything.add")}</button>
    </form>}
    {current.id !== root.id && !isArea(current.id) && !currentProject && <button type="button" className="btn quiet" disabled={busy} onClick={() => { void change(day, { op: current.done ? "outline-reopen" : "outline-complete", revision: day.revision, id: current.id, confirm: true }); }}>{t(current.done ? "everything.reopen" : "everything.done")}</button>}
  </div>;
  return <section className="everything" aria-label={t("everything.label")} aria-busy={busy}>
    {controls}
    {error && <div role="alert"><p>{error}</p><button type="button" className="btn" disabled={busy} onClick={() => { void retry(); }}>{t("everything.reload")}</button></div>}
    {parents.reduceRight<ReactNode>((inner, parent) => <div className="anc" key={parent.id}>
      <button type="button" className="anch" data-zone={drop?.id === parent.id ? drop.zone : undefined} onClick={() => { openRow(parent.id, listing); }} onDragOver={event => { dropOn(event, parent, true); }} onDrop={event => { dropOn(event, parent, true, true); }}>‹ {parent.title}</button>
      {inner}
    </div>, body)}
  </section>;
}
