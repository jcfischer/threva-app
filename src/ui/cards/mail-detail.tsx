import type { DeskMailDetailMessage, DeskMailDetailResponse } from "@the-metafactory/cortex/desk-api";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useQueue } from "./act";

function MessageText({ message }: { message: DeskMailDetailMessage }) {
  const { t } = useI18n();
  return (
    <>
      <div className="mail-detail-text">{message.text}</div>
      {message.truncated && <p role="status">{t("card.mail.detail.partial")}</p>}
      {message.quoted && (
        <details>
          <summary>{t("card.mail.detail.quoted")}</summary>
          <blockquote className="mail-detail-text">{message.quoted}</blockquote>
        </details>
      )}
    </>
  );
}

function MailDetailBody({ mailKey }: { mailKey: string }) {
  const { client } = useQueue();
  const { t } = useI18n();
  const [detail, setDetail] = useState<DeskMailDetailResponse | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void client.mail.detail(mailKey, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok) setDetail(result.data);
      else {
        const status = (result.body as { status?: unknown } | null)?.status;
        setDetail({ status: status === "unknown" || status === "missing" || status === "unavailable" || status === "forbidden"
          ? status : "failed" });
      }
    });
    return () => { controller.abort(); };
  }, [client, mailKey]);

  if (detail?.status !== "found") {
    const status = detail === null ? "loading" : detail.status === "failed" || detail.status === "invalid" ? "failed" : "unavailable";
    return <p role="status">{t(`card.mail.detail.${status}`)}</p>;
  }
  return (
    <>
      <MessageText message={detail.current} />
      {(detail.prior.length > 0 || detail.historyLimited) && (
        <details>
          <summary>{t("card.mail.detail.prior")}</summary>
          {detail.prior.map(earlier => (
            <div key={earlier.messageId}>
              {earlier.status === "found" ? (
                <>
                  <p>{earlier.place === "sent" && <span>{t("card.mail.detail.sent")} · </span>}{earlier.from} · <time dateTime={earlier.receivedAt}>{earlier.receivedAt}</time></p>
                  <MessageText message={earlier} />
                </>
              ) : (
                <p>{t(earlier.status === "failed" ? "card.mail.detail.failed" : "card.mail.detail.priorUnavailable")}</p>
              )}
            </div>
          ))}
          {detail.historyLimited && <p>{t("card.mail.detail.historyLimited")}</p>}
        </details>
      )}
    </>
  );
}

export function MailDetail({ mailKey }: { mailKey: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <details className="mail-detail" onToggle={event => { setOpen(event.currentTarget.open); }}>
      <summary>{t("card.mail.detail.read")}</summary>
      {open && <MailDetailBody key={mailKey} mailKey={mailKey} />}
    </details>
  );
}
