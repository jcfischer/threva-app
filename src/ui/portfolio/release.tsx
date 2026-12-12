import type { Discovery, DiscoveryAction } from "@desk/discovery";
import type { HierarchyData } from "@desk/portfolio";
import { useI18n } from "../i18n";

type Grant = NonNullable<Discovery["releases"]>[number];
type Audience = Grant["audience"];
interface Props {
  audience: Audience;
  choose: (value: Audience) => void;
  project: string;
  work: HierarchyData["work"];
  releases: Grant[];
  review: (action: DiscoveryAction) => void;
}
const audiences = ["personal", "office", "public"] as const;
const fields = ["title", "progress", "health", "trend", "attention"] as const;

export function Sharing({ audience, choose, project, work, releases, review }: Props) {
  const { t } = useI18n();
  const current = releases.find(row => row.project === project && row.audience === audience);
  const candidates = work?.filter(row => row.projects.includes(project)) ?? [];
  return <details>
    <summary>{t("release.sharing")} · {project}</summary>
    <label>{t("release.audience")} <select value={audience} onChange={event => {
      const match = audiences.find(value => value === event.currentTarget.value);
      if (match) choose(match);
    }}>
      {audiences.map(key => <option key={key} value={key}>{t(`release.${key}`)}</option>)}
    </select></label>
    <p>{current ? current.fields.map(key => t(`release.${key}`)).join(" · ") : t("release.private")}</p>
    <form className="project-fields" key={audience + project} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      review({ kind: "release", project, audience,
        fields: fields.filter(key => data.has(key)),
        work: candidates.filter(row => data.has("item-" + row.id)).map(row => row.id) });
    }}>
      <small>{t("release.notice")}</small>
      {fields.map(key => <label key={key}>
        <input type="checkbox" name={key} required={key === "title"} defaultChecked={current?.fields.includes(key)} /> {t(`release.${key}`)}
      </label>)}
      <small>{t("release.required")}</small>
      {!!candidates.length && <fieldset><legend>{t("release.work")}</legend>
        {candidates.map(row => <label key={row.id}>
          <input type="checkbox" name={"item-" + row.id} defaultChecked={current?.work.includes(row.id)} /> {row.title} · {row.id}
        </label>)}
      </fieldset>}
      <button className="btn">{t("hierarchy.review")}</button>
      {current && <button className="btn quiet" type="button" onClick={() => {
        review({ kind: "release", project, audience, fields: [], work: [] });
      }}>{t("release.revoke")}</button>}
    </form>
  </details>;
}
