import { useState, type ReactNode } from "react";
import type { LiveWorkRun, LiveWorkSnapshot } from "@desk/types";
import { type I18n, useI18n } from "../i18n";
import { groupings, useLivePreferences } from "./live-preferences";
import { Placement, StandalonePlacements, type Placements } from "./live-placement";
import { RunProgress } from "./live-progress";
import { RunDisclosure, RunDetails, State, useRunTitle } from "./live-detail";

interface RunNode {
  run: LiveWorkRun;
  children: RunNode[];
}

function runTrees(runs: LiveWorkSnapshot["runs"]) {
  const nodes = new Map<string, RunNode>(runs.map(run => [run.id, { run, children: [] }]));
  const roots: RunNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.run.parentRunId && nodes.get(node.run.parentRunId);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

interface Inspection {
  placements?: Placements;
  snapshot: LiveWorkSnapshot;
  pinButton: (run: LiveWorkRun) => ReactNode;
}

function RunTree({ nodes, inspection }: { nodes: RunNode[]; inspection: Inspection }) {
  return <ul className="live-tree">
    {nodes.map(node => <RunBranch key={node.run.id} node={node} inspection={inspection} />)}
  </ul>;
}

function RunBranch({ node: { run, children }, inspection }: { node: RunNode; inspection: Inspection }) {
  const detail = useLivePreferences().detail.value;
  const { snapshot } = inspection;
  const { tn } = useI18n();
  const title = useRunTitle();
  const [expanded, setExpanded] = useState(false);
  return <li>
    <div className="live-row">
      <button className="live-inspect" type="button" aria-expanded={expanded} onClick={() => { setExpanded(!expanded); }}>
        <State run={run} />
        <strong>{title(run)}</strong>
        {!expanded && detail !== "minimal" && run.phase && <span>{run.phase}</span>}
        {children.length > 0 && <span>{tn("wall.live.children", children.length)}</span>}
      </button>
      {inspection.pinButton(run)}
    </div>
    <Placement inspect item={inspection.placements?.matched.get(run.id)} />
    {expanded && <RunDetails inspect run={run} observedAt={snapshot.observedAt} />}
    <RunProgress run={run} ready={snapshot.sources.some(row => row.source === run.source && row.state === "ready")} />
    {expanded && children.length > 0 && <RunTree nodes={children} inspection={inspection} />}
  </li>;
}

const NO_PROJECT = "-";
const projectOf = ({ run }: RunNode) => run.projectId ?? NO_PROJECT;
const sessionOf = ({ run }: RunNode) => run.sessionId;

function projectNames(projects: Map<string, LiveWorkRun[]>, t: I18n["t"]) {
  const names = new Map(Array.from(projects, ([key, runs], index) => [
    key, key === NO_PROJECT ? t("wall.live.ungrouped") :
      runs.find(run => run.project)?.project ?? t("wall.live.unnamed", { number: index + 1 }),
  ]));
  const reserved = new Set([t("wall.live.all")]);
  for (const name of names.values()) reserved.add(name);
  for (const [name, entries] of Map.groupBy(names, ([, label]) => label)) {
    if (entries.length === 1 && name !== t("wall.live.all")) continue;
    let number = 1;
    for (const [key] of entries) {
      let label = t("wall.live.numbered", { name, number });
      while (reserved.has(label)) label = t("wall.live.numbered", { name, number: ++number });
      reserved.add(label);
      names.set(key, label);
      number++;
    }
  }
  return names;
}

export function LiveExplorer({ snapshot, pinButton, placements }: Inspection) {
  const { t } = useI18n();
  const { value: group, choose: setGroup } = useLivePreferences().group;
  const [filter, setFilter] = useState("");
  const projects = Map.groupBy(snapshot.runs, run => run.projectId ?? NO_PROJECT);
  const names = projectNames(projects, t);
  const selected = projects.has(filter) ? filter : "";
  const visible = runTrees(projects.get(selected) ?? snapshot.runs);
  const sessions = Map.groupBy(snapshot.runs, run => run.sessionId);
  const labels = new Map(Array.from(sessions.keys(), (key, index) => [key, t("wall.live.sessionName", { number: index + 1 })]));
  const groups = Map.groupBy(visible, group === "project" ? projectOf : sessionOf);
  const inspection = { snapshot, pinButton, placements };

  return <div className="live-explorer">
    <div className="live-filters">
      <label>{t("wall.live.group")}
        <select value={group} onChange={event => { setGroup(event.currentTarget.value); }}>
          {groupings.map(value => <option key={value} value={value}>{t(`wall.live.${value}`)}</option>)}
        </select>
      </label>
      <label>{t("wall.live.filter")}
        <select value={selected} onChange={event => { setFilter(event.currentTarget.value); }}>
          <option value="">{t("wall.live.all")}</option>
          {Array.from(names, ([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
    </div>
    {groups.size === 0 && !placements?.standalone.length && <p>{t("wall.live.noRuns")}</p>}
    {Array.from(groups, ([key, nodes]) => <RunDisclosure initiallyOpen key={`${group}:${key}`} className="live-group"
      summary={group === "project" ? names.get(key) : labels.get(key)}>
      {group === "session" ? <RunTree nodes={nodes} inspection={inspection} /> :
        Array.from(Map.groupBy(nodes, sessionOf), ([session, trees]) => trees.length === 1
          ? <RunTree key={session} nodes={trees} inspection={inspection} />
          : <RunDisclosure key={session} initiallyOpen className="live-session" summary={labels.get(session)}>
            <RunTree nodes={trees} inspection={inspection} />
          </RunDisclosure>)}
    </RunDisclosure>)}
    {!selected && placements && <StandalonePlacements items={placements.standalone} inspect />}
  </div>;
}
