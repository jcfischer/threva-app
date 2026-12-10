import type { DeskPhrase } from "@the-metafactory/cortex/desk-api";
import type { DayGap, DeskAction, DeskLink, MailSweep, PickCode } from "@desk/types";
import type { I18n, TextKey } from "./index";

export function phraseText(phrase: DeskPhrase, i18n: I18n): string | null {
  switch (phrase.code) {
    case "task.link": return i18n.t("phrase.taskLink", { id: phrase.params.id });
    case "mail.sweep-category": return i18n.t("phrase.sweepCategory", { category: phrase.params.category });
    case "mailrule.release": return i18n.t("phrase.mailruleRelease", { count: phrase.params.count });
    case "mail.assistant": return i18n.t("phrase.mailAssistant", { name: phrase.params.name });
    case "assistant.retry": return i18n.t("phrase.assistantRetry", { name: phrase.params.name });
    case "vip.add": return phrase.params.name === undefined ? i18n.t("phrase.vipAddSender") : i18n.t("phrase.vipAdd", { name: phrase.params.name });
    case "meeting.join": return i18n.t("phrase.meetingJoin");
    case "meeting.open": return i18n.t("phrase.meetingOpen");
    case "ranger.ruling": return i18n.t("phrase.rangerRuling");
    case "mail.junk-review": return i18n.t("phrase.mailJunkReview");
    case "goal.run-check": return i18n.t("phrase.goalRunCheck");
    case "waiting.nudge": return i18n.t("phrase.waitingNudge");
    case "waiting.snooze": return i18n.tn("phrase.waitingSnooze", phrase.params.days, { days: phrase.params.days });
    default: return null;
  }
}

export function roundPhraseText(phrase: DeskPhrase, i18n: I18n, time: (at: string) => string): string | null {
  switch (phrase.code) {
    case "mail.put-back": return i18n.t("round.putBack.done", { time: time(phrase.params.nextAt) });
    case "mail.put-back-undone": return i18n.t("round.undone");
    case "mail.put-back-next-round": return i18n.t("round.staysFirst");
    default: return null;
  }
}

const PICK_TEXT: Record<PickCode, TextKey> = {
  "day.task-fits": "day.pick.taskFits",
  "day.first-task": "day.pick.firstTask",
  "day.fit-unverified": "day.pick.fitUnverified",
};

export function pickText(code: PickCode, i18n: I18n): string {
  return i18n.t(PICK_TEXT[code]);
}

export function gapText(gap: DayGap, i18n: I18n): string | null {
  const title = (event: { title: string }) => (event.title.trim() ? event.title : i18n.t("day.gap.private"));
  switch (gap.kind) {
    case "bounded": return i18n.t("day.gap.bounded", { minutes: gap.minutes, title: title(gap.event) });
    case "busy": return i18n.t("day.gap.busy", { title: title(gap.event), time: i18n.time(new Date(gap.until)) });
    case "unknown": return i18n.t("day.gap.unknown");
    case "open": return null;
  }
}

const servedPhrase = (labelPhrase: DeskPhrase | undefined, i18n: I18n): string | null =>
  labelPhrase === undefined ? null : phraseText(labelPhrase, i18n);

const catalogKey = <K extends string>(map: Partial<Record<K, TextKey>>, code: K): TextKey | undefined =>
  Object.hasOwn(map, code) ? map[code] : undefined;

const LINK_TEXT: Partial<Record<DeskLink["kind"], TextKey>> = {
  mail: "link.mail",
  issue: "link.issue",
  report: "link.report",
  source: "link.source",
  "unsubscribe-page": "link.unsubscribePage",
  task: "link.task",
  meeting: "link.meeting",
  "meeting-join": "link.meetingJoin",
};

export function linkText(link: DeskLink, i18n: I18n): string {
  return servedPhrase(link.labelPhrase, i18n) ?? i18n.t(catalogKey(LINK_TEXT, link.kind) ?? "action.open", { url: link.url });
}

const SWEEP_TEXT: Partial<Record<MailSweep["kind"], Partial<Record<MailSweep["basis"], TextKey>>>> = {
  bundle: { list: "sweep.bundle.list", sender: "sweep.bundle.sender", similar: "sweep.bundle.similar" },
  sweep: { list: "sweep.sweep.list", sender: "sweep.sweep.sender", age: "sweep.sweep.age" },
  digest: { day: "sweep.digest.day" },
};

export function sweepText(sweep: Pick<MailSweep, "kind" | "basis" | "labelPhrase">, i18n: I18n): string {
  const key = SWEEP_TEXT[sweep.kind]?.[sweep.basis];
  return servedPhrase(sweep.labelPhrase, i18n) ?? (key === undefined ? "" : i18n.t(key));
}

const ACTION_TEXT: Partial<Record<string, TextKey>> = {
  open: "action.open",
  detail: "action.detail",
  snooze: "action.snooze",
  "mail.unsubscribe.page": "action.unsubscribePage",
  "ranger.rule": "card.agent.action.ranger.rule",
  "ranger.retry": "card.agent.action.ranger.retry",
  "ranger.approve": "card.agent.action.ranger.approve",
};

export function actionText(action: Pick<DeskAction, "id" | "labelPhrase" | "content">, i18n: I18n): string {
  const key = catalogKey(ACTION_TEXT, action.id);
  return action.content ?? servedPhrase(action.labelPhrase, i18n) ?? (key === undefined ? action.id : i18n.t(key));
}
