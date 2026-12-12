import { useRef, useState, type ReactNode } from "react";
import type { Entry, HierarchyData, ProjectSubmission } from "@desk/portfolio";
import { useI18n, type TextKey } from "../i18n";

type Project = HierarchyData["projects"][number];
type Edit = ProjectSubmission["project"];
interface Props {
  editor?: HierarchyData["editor"]; projects: Project[]; records: Entry[]; saving: boolean;
  inspect: (id: string) => void; submit: (change: Edit) => Promise<boolean>;
};
type Choose = (row: Project) => void;
interface Draft { step: "edit" | "review"; value: Edit };
const modes = ["activity", "equal", "weighted"] as const;
const states = ["draft", "active", "paused", "completed", "archived"] as const;

function editable(row: Project): Edit {
  const { effectiveGoals: _goals, ...fields } = row;
  return fields;
}

function validWeights(row: Edit): Edit {
  if (!row.weights) return row;
  const weights = Object.fromEntries(Object.entries(row.weights).filter(([id]) => id === row.parent || row.contributesTo.includes(id)));
  return { ...row, weights };
}

function Tree({ projects, current, choose, move, saving, editor }: Pick<Props, "projects" | "saving" | "editor"> & {
  current: string | undefined; choose: Choose; move: (row: Project, target: string | null) => void;
}) {
  const { t } = useI18n();
  const [closed, collapse] = useState(new Set<string>());
  const [query, search] = useState("");
  const drag = useRef<Project | null>(null);
  const branches = new Map<string | null, Project[]>();
  for (const project of projects) {
    const siblings = branches.get(project.parent) ?? [];
    siblings.push(project);
    branches.set(project.parent, siblings);
  }
  const term = query.trim().toLocaleLowerCase();
  function drop(target: string | null) {
    const row = drag.current;
    drag.current = null;
    if (editor && !saving && row && projects.includes(row) && row.id !== target && row.parent !== target) move(row, target);
  }
  function branch(row: Project): ReactNode {
    const children = term ? undefined : branches.get(row.id);
    const opened = !closed.has(row.id);
    return <li key={row.id}>
      <div className="project-row" onDragOver={e => { if (drag.current) e.preventDefault(); }} onDrop={e => { e.preventDefault(); drop(row.id); }}>
        {children && <button type="button" aria-expanded={opened} aria-label={t(opened ? "hierarchy.collapse" : "hierarchy.expand") + " · " + row.title}
          onClick={() => {
            const next = new Set(closed);
            if (opened) next.add(row.id); else next.delete(row.id);
            collapse(next);
          }}>{opened ? "▾" : "▸"}</button>}
        <button type="button" draggable={!!editor && !saving} onDragStart={e => {
          drag.current = row;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("application/x-threva-project", "move");
        }} onDragEnd={() => { drag.current = null; }} onClick={() => { choose(row); }} aria-current={current === row.id}>
          <small>{row.id}</small>{row.title}
        </button>
      </div>
      {children && opened && <ul>{children.map(branch)}</ul>}
    </li>;
  }
  const roots = term ? projects.filter(row => (row.id + " " + row.title).toLocaleLowerCase().includes(term)) : branches.get(null) ?? [];
  return <nav className="project-tree" aria-label={t("hierarchy.hierarchy")}>
    <input type="search" value={query} aria-label={t("portfolio.filter")} placeholder={t("portfolio.filter")} onInput={e => { search(e.currentTarget.value); }} />
    <div className="project-root" onDragOver={e => { if (drag.current) e.preventDefault(); }}
      onDrop={e => { e.preventDefault(); drop(null); }}>{t("hierarchy.top")}</div>
    <ul>{roots.map(branch)}</ul>
    {!roots.length && <p>{t(term ? "hierarchy.noMatch" : "portfolio.noProjects")}</p>}
    {editor && projects.length > 1 && <p className="faint">{t("hierarchy.moveHelp")}</p>}
  </nav>;
}

function Connections({ row, projects, records, choose, inspect }: Pick<Props, "projects" | "records" | "inspect"> & { row: Project; choose: Choose }) {
  const { t } = useI18n();
  const byId = new Map(projects.map(p => [p.id, p]));
  const groups = [
    ["parent", row.parent ? [row.parent] : []],
    ["more", row.contributesTo],
    ["sub", projects.filter(p => p.parent === row.id).map(p => p.id)],
    ["contributors", projects.filter(p => p.contributesTo.includes(row.id)).map(p => p.id)],
    ["effective", row.effectiveGoals],
    ["excluded", row.excludeGoals],
  ] as const;
  return <section aria-label={t("hierarchy.graph")} className="project-graph">
    <strong>{row.title}</strong>
    {groups.map(([label, ids]) => <div key={label}>
      <h4>{t(`hierarchy.${label}`)}</h4>
      {!ids.length && <small>{t("hierarchy.none")}</small>}
      {ids.map(id => {
        const target = byId.get(id);
        const title = target?.title ?? records.find(r => r.id === id)?.title;
        return <button key={id} type="button" className="btn quiet" onClick={() => {
          if (target) choose(target); else inspect(id);
        }}>{id} · {title}</button>;
      })}
    </div>)}
  </section>;
}

function Fields({ initial, projects, records, review, cancel }: Pick<Props, "projects" | "records"> & {
  initial: Edit; review: (row: Edit) => void; cancel: () => void;
}) {
  const { t } = useI18n();
  const [invalid, setInvalid] = useState(false);
  const [parent, setParent] = useState(initial.parent ?? "");
  const creating = !projects.some(p => p.id === initial.id);
  const targets = projects.filter(p => p.id !== initial.id);
  const [entered, setEntered] = useState<Partial<Record<string, string>>>({});
  const [additional, setAdditional] = useState(initial.contributesTo);
  const [query, search] = useState("");
  const term = query.trim().toLocaleLowerCase();
  const contributesTo = additional.filter(id => id !== parent);
  const connected = new Set([parent, ...contributesTo]);
  const candidates = targets.filter(p => !connected.has(p.id) && (p.id + " " + p.title).toLocaleLowerCase().includes(term));
  const goals = records.filter(r => r.kind === "goal");
  return <form className="project-fields" autoComplete="off" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const get = (key: string) => {
      const value = data.get(key);
      return typeof value === "string" ? value.trim() : "";
    };
    const id = creating ? get("id") : initial.id;
    const title = get("title");
    const mode = modes.find(v => v === get("mode"));
    const lifecycle = states.find(v => v === get("life"));
    if (!title || !id || !mode || !lifecycle || (creating && targets.some(p => p.id === id))) {
      setInvalid(true);
      return;
    }
    const weights = Object.fromEntries(targets.flatMap(p => {
      const w = get("weight-" + p.id);
      return w ? [[p.id, Number(w)]] : [];
    }));
    const direct = get("direct");
    if ((direct && (!Number.isFinite(Number(direct)) || Number(direct) <= 0)) || Object.values(weights).some(w => !Number.isFinite(w) || w <= 0)) {
      setInvalid(true);
      return;
    }
    review(validWeights({ id, title, lifecycle, parent: parent || null, contributesTo, mode, weights,
      ...(direct ? { directWeight: Number(direct) } : {}),
      addGoals: goals.filter(g => get(g.id) === "add").map(g => g.id),
      excludeGoals: goals.filter(g => get(g.id) === "exclude").map(g => g.id) }));
  }}>
    {creating && <label>{t("portfolio.id")}<input name="id" defaultValue={initial.id} required pattern="P[A-Za-z0-9_\-]{1,127}" /></label>}
    <label>{t("portfolio.name")}<input name="title" required maxLength={512} defaultValue={initial.title} /></label>
    <label>{t("portfolio.life")}<select name="life" defaultValue={initial.lifecycle}>
      {states.map(value => <option key={value} value={value}>{t(`portfolio.${value}`)}</option>)}
    </select></label>
    <label>{t("hierarchy.parent")}<select name="parent" value={parent} onChange={e => { setParent(e.currentTarget.value); }}>
      <option value="">{t("hierarchy.top")}</option>
      {targets.map(p => <option key={p.id} value={p.id}>{p.id} · {p.title}</option>)}
    </select></label>
    <label>{t("hierarchy.mode")}<select name="mode" defaultValue={initial.mode ?? "activity"}>
      {modes.map(value => <option key={value} value={value}>{t(`hierarchy.${value}`)}</option>)}
    </select></label>
    <label>{t("hierarchy.own")}<input type="number" name="direct" min="0" step="any" defaultValue={initial.directWeight} /></label>
    {!!targets.length && <fieldset><legend>{t("hierarchy.more")}</legend>
      <input type="search" aria-label={t("hierarchy.more")} placeholder={t("portfolio.filter")} value={query}
        onChange={e => { search(e.currentTarget.value); }} />
      <select name="contribution" aria-label={t("hierarchy.add")} value="" onChange={e => {
        const id = e.currentTarget.value;
        if (id) setAdditional([...additional, id]);
        search("");
      }}>
        <option disabled value="">{t(candidates.length ? "hierarchy.add" : "hierarchy.noMatch")}</option>
        {candidates.map(p => <option key={p.id} value={p.id}>{p.id} · {p.title}</option>)}
      </select>
      {targets.filter(p => connected.has(p.id)).map(p => <div key={p.id}>
        {p.id === parent ? <span>{p.id} · {p.title}</span> :
          <label><input name={"also-" + p.id} type="checkbox" checked onChange={() => { setAdditional(additional.filter(id => id !== p.id)); }} /> {p.id} · {p.title}</label>}
        <label>{t("hierarchy.weight")} · {p.id}<input type="number" min="0" step="any" name={"weight-" + p.id} value={entered[p.id] ?? initial.weights?.[p.id] ?? ""}
          onInput={e => { setEntered({ ...entered, [p.id]: e.currentTarget.value }); }} /></label>
      </div>)}
    </fieldset>}
    {!!goals.length && <fieldset><legend>{t("portfolio.goals")}</legend>
      {goals.map(g => <label key={g.id}>{g.id} · {g.title}
        <select name={g.id} defaultValue={initial.addGoals.includes(g.id) ? "add" : initial.excludeGoals.includes(g.id) ? "exclude" : "inherit"}>
          {(["inherit", "add", "exclude"] as const).map(v => <option key={v} value={v}>{t(`hierarchy.${v}`)}</option>)}
        </select>
      </label>)}
    </fieldset>}
    {invalid && <p role="alert">{t("hierarchy.invalid")}</p>}
    <div><button className="btn" type="submit">{t("hierarchy.review")}</button>
      <button className="btn quiet" type="button" onClick={cancel}>{t("hierarchy.cancel")}</button></div>
  </form>;
}

function Preview({ value, original, cancel, apply, upgrade }: { upgrade: boolean; value: Edit; original?: Project; cancel: () => void; apply: () => void }) {
  const { t } = useI18n();
  const [consent, setConsent] = useState(false);
  const rows: [TextKey, (p: Edit) => string | number | undefined][] = [
    ["portfolio.id", p => p.id],
    ["portfolio.name", p => p.title],
    ["portfolio.life", p => t(`portfolio.${p.lifecycle}`)],
    ["hierarchy.parent", p => p.parent ?? t("hierarchy.top")],
    ["hierarchy.more", p => p.contributesTo.join(", ")],
    ["hierarchy.add", p => p.addGoals.join(", ")],
    ["hierarchy.exclude", p => p.excludeGoals.join(", ")],
    ["hierarchy.mode", p => t(`hierarchy.${p.mode ?? "activity"}`)],
    ["hierarchy.own", p => p.directWeight],
    ["hierarchy.weight", p => Object.entries(p.weights ?? {}).map(([id, n]) => id + " · " + String(n)).join(", ")],
  ];
  const display = (v: string | number | undefined) => v === undefined || v === "" ? "—" : v;
  return <section className="project-preview">
    <h3>{t("hierarchy.review")}</h3>
    <table><thead><tr><th>{t("hierarchy.change")}</th><th>{t("hierarchy.before")}</th><th>{t("hierarchy.after")}</th></tr></thead>
      <tbody>{rows.map(([label, read]) => <tr key={label}>
        <th scope="row">{t(label)}</th><td>{display(original && read(original))}</td><td>{display(read(value))}</td>
      </tr>)}</tbody></table>
    <p>{t("hierarchy.affects")}</p><p>{t("hierarchy.private")}</p>
    {upgrade && <label><input type="checkbox" checked={consent} onChange={e => { setConsent(e.currentTarget.checked); }} /> {t("hierarchy.upgrade")}</label>}
    <button type="button" className="btn" disabled={upgrade && !consent} onClick={apply}>{t("hierarchy.confirm")}</button>
    <button type="button" className="btn quiet" onClick={cancel}>{t("hierarchy.cancel")}</button>
  </section>;
}

export function Hierarchy({ projects, records, saving, inspect, submit, editor }: Props) {
  const { t } = useI18n();
  const [selected, select] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const current = projects.find(p => p.id === selected) ?? projects.at(0);
  const cancel = () => { setDraft(undefined); };
  const review = (value: Edit) => { setDraft({ step: "review", value }); };
  const choose = (row: Project) => { select(row.id); cancel(); };
  const start = () => { setDraft({ step: "edit", value: { id: "", title: "", lifecycle: "draft", parent: null, contributesTo: [], addGoals: [], excludeGoals: [] } }); };
  const move = (row: Project, parent: string | null) => {
    select(row.id);
    review(validWeights({ ...editable(row), parent, contributesTo: row.contributesTo.filter(id => id !== parent) }));
  };
  return <section className="project-view">
    <div className="portfolio-head"><h2>{t("hierarchy.title")}</h2>{editor && <button className="btn" type="button" disabled={saving || !!draft} onClick={start}>{t("hierarchy.create")}</button>}</div>
    {!editor && <p role="status">{t("hierarchy.readOnly")}</p>}
    <div className="portfolio-grid">
      <fieldset disabled={saving || !!draft}>
        <Tree editor={editor} projects={projects} current={current?.id} choose={choose} move={move} saving={saving || !!draft} />
      </fieldset>
      <div className="portfolio-inspector">
        {draft?.step === "edit" ? <Fields initial={draft.value} projects={projects} records={records} review={review} cancel={cancel} /> :
          draft ? <Preview upgrade={editor?.requiresUpgrade === 1} value={draft.value} original={projects.find(p => p.id === draft.value.id)} cancel={cancel} apply={() => {
            void submit(draft.value).then(ok => { if (ok) { select(draft.value.id); cancel(); } else setDraft({ step: "edit", value: draft.value }); });
          }} /> : current && <>
            <div className="portfolio-head"><h3>{current.id} · {t(`portfolio.${current.lifecycle}`)}</h3>
              {editor && <button type="button" className="btn" onClick={() => { setDraft({ step: "edit", value: editable(current) }); }}>{t("hierarchy.edit")}</button>}
            </div>
            <Connections row={current} projects={projects} records={records} choose={choose} inspect={inspect} />
          </>}
      </div>
    </div>
  </section>;
}
