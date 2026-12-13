import { useState } from "react";
import type { Discovery, DiscoveryAction } from "@desk/discovery";
import type { HierarchyData } from "@desk/portfolio";
import { useI18n } from "../i18n";

type Grant = NonNullable<Discovery["releases"]>[number];
type Audience = Grant["audience"];
interface Props {
  audience: Audience;
  choose: (value: Audience) => void;
  target: HierarchyData["projects"][number];
  work: HierarchyData["work"];
  releases: Grant[];
  review: (action: DiscoveryAction) => void;
}
const audiences = ["personal", "office", "public"] as const;
const fields = ["title", "progress", "health", "trend", "attention"] as const;

export function Sharing({ audience, choose, target, work, releases, review }: Props) {
  const { t } = useI18n();
  const [invalid, warn] = useState(false);
  const project = target.id;
  const current = releases.find(row => row.project === project && row.audience === audience);
  const candidates = work?.filter(row => row.projects.includes(project)) ?? [];
  const allowed = new Set(current?.work);
  const available = new Set(candidates.map(row => row.id));
  const unavailable = current?.work.some(id => !available.has(id));
  return <details>
    <summary>{t("release.sharing")} · {project}</summary>
    <label>{t("release.audience")} <select value={audience} onChange={event => {
      const match = audiences.find(value => value === event.currentTarget.value);
      if (match) { warn(false); choose(match); }
    }}>
      {audiences.map(key => <option key={key} value={key}>{t(`release.${key}`)}</option>)}
    </select></label>
    <p>{current ? current.fields.map(key => t(`release.${key}`)).join(" · ") : t("release.private")}</p>
    {target.lifecycle === "archived" ? <p>{t("release.archived")}</p>
      : unavailable ? <p>{t("release.unavailable")}</p> : <form key={audience} className="project-fields" onChange={() => { warn(false); }} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const items = candidates.filter(row => data.has("item-" + row.id)).map(row => row.id);
      if (!data.has("progress") && (data.has("health") || data.has("trend") || (items.length && !data.has("attention")))) {
        warn(true);
        return;
      }
      review({ kind: "release", project, audience, fields: fields.filter(key => data.has(key)), work: items });
    }}>
      <small>{t("release.notice")}</small>
      {fields.map(key => <label key={key}>
        <input type="checkbox" name={key} required={key === "title"} defaultChecked={current?.fields.includes(key)} /> {t(`release.${key}`)}
      </label>)}
      <small role={invalid ? "alert" : undefined}>{t("release.required")}</small>
      {!!candidates.length && <fieldset><legend>{t("release.work")}</legend>
        {candidates.map(row => <label key={row.id}>
          <input type="checkbox" name={"item-" + row.id} defaultChecked={allowed.has(row.id)} /> {row.title} · {row.id}
        </label>)}
      </fieldset>}
      <button className="btn">{t("hierarchy.review")}</button>
    </form>}
    {current && <button className="btn quiet" type="button" onClick={() => {
      review({ kind: "release", project, audience, fields: [], work: [] });
    }}>{t("release.revoke")}</button>}
  </details>;
}
