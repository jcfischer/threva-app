import { safeHref } from "@desk/safe-link";
import type { MailRound, MailRoundMail } from "@desk/types";
import { useDeskAct } from "../act/use-act";
import { useI18n, type I18n } from "../i18n";
import { roundPhraseText } from "../i18n/served";
import type { Entry } from "../queue/order";
import { useQueue } from "./act";
import { MailCard, SweepCard } from "./mail-cards";
import { MailDetail } from "./mail-detail";
import { Card, CardFooterContext, CardFrameContext, ErrorLine } from "./parts";

const dayIn = (at: Date, timeZone?: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

export function roundTime(at: string, i18n: Pick<I18n, "locale">, now: number, timeZone?: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  const time = new Intl.DateTimeFormat(i18n.locale, { timeZone, hour: "2-digit", minute: "2-digit" }).format(date);
  if (dayIn(date, timeZone) === dayIn(new Date(now), timeZone)) return time;
  return `${new Intl.DateTimeFormat(i18n.locale, { timeZone, weekday: "short" }).format(date)} ${time}`;
}

export function RoundLines({ round }: { round: Pick<MailRound, "unavailable"> }) {
  const { t } = useI18n();
  return (
    <>
      {round.unavailable.mail.length > 0 && <span className="faint">{t("round.unavailable.mail")}</span>}
      {round.unavailable.calendar.length > 0 && <span className="faint">{t("round.unavailable.calendar")}</span>}
    </>
  );
}

function MemberCard({ mail }: { mail: MailRoundMail }) {
  const { t } = useI18n();
  const link = safeHref(mail.url);
  return (
    <Card eyebrow={t("round.eyebrow")} itemKey={mail.key}>
      <span className="q">{mail.subject}</span>
      <span className="sub">{mail.from}</span>
      <MailDetail key={mail.key} mailKey={mail.key} />
      {link && (
        <div className="row">
          <a className="btn quiet" href={link} target="_blank" rel="noreferrer">
            {t("card.mail.open")}
          </a>
        </div>
      )}
    </Card>
  );
}

export function RoundCard({ entry, now }: { entry: Extract<Entry, { type: "round" }>; now: number }) {
  const i18n = useI18n();
  const { t, tn } = i18n;
  const { client, refresh, onReceipt } = useQueue();
  const { busy, error, act } = useDeskAct(refresh);
  const { round, step } = entry;
  const putBack = async (key: string) => {
    const { id: roundId, revision } = round;
    const result = await act({ putBack: key, roundId, revision }, (requestId) => client.mail.roundPutBack({ roundId, revision, key }, requestId));
    if (result.ok) {
      const at = (iso: string) => roundTime(iso, i18n, now, entry.timeZone);
      const phrase = result.data.messagePhrase;
      const nextAt = result.data.mailRound?.nextScheduledAt ?? round.nextScheduledAt;
      const message = (phrase && roundPhraseText(phrase, i18n, at)) ?? t("round.putBack.done", { time: at(nextAt) });
      onReceipt?.({ kind: "round", message, ...(result.data.undo ? { undo: result.data.undo } : {}) });
    } else if (result.status === 409) refresh();
  };
  const footer = (
    <>
      {step.kind === "mail" && (
        <div className="row">
          <button type="button" className="btn quiet" disabled={busy} onClick={() => void putBack(step.mail.key)}>
            {t("round.putBack")}
          </button>
        </div>
      )}
      {round.waiting > 0 && <span className="faint">{tn("round.waiting", round.waiting)}</span>}
      <RoundLines round={round} />
      <ErrorLine error={error} />
    </>
  );
  return (
    <CardFrameContext.Provider value={{ eyebrow: t("round.eyebrow"), pill: <span className="pill">{tn("round.left", round.mails.length)}</span> }}>
      <CardFooterContext.Provider value={footer}>
        {step.kind === "group" ? (
          <SweepCard key={step.sweep.id} sweep={step.sweep} />
        ) : step.item ? (
          <MailCard key={step.item.key} item={step.item} learning={entry.learning} />
        ) : (
          <MemberCard key={step.mail.key} mail={step.mail} />
        )}
      </CardFooterContext.Provider>
    </CardFrameContext.Provider>
  );
}
