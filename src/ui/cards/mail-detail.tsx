import type { DeskMailDetailMessage, DeskMailDetailResponse } from "@the-metafactory/cortex/desk-api";
import { useEffect, useRef, useState } from "react";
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

type DetailRead = Extract<DeskMailDetailResponse, { status: "found" }> | "loading" | "failed" | "unavailable";

function readStatus(status: unknown): "failed" | "unavailable" {
  return status === "unknown" || status === "missing" || status === "unavailable" || status === "forbidden"
    ? "unavailable" : "failed";
}

function MailDetailBody({ mailKey }: { mailKey: string }) {
  const { client } = useQueue();
  const { t, locale } = useI18n();
  const [detail, setDetail] = useState<DetailRead>("loading");
  useEffect(() => {
    const controller = new AbortController();
    void client.mail.detail(mailKey, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data.status === "found") {
        setDetail(result.data);
        return;
      }
      const status = result.ok ? result.data.status : (result.body as { status?: unknown } | null)?.status;
      setDetail(readStatus(status));
    });
    return () => { controller.abort(); };
  }, [client, mailKey]);

  if (typeof detail === "string") return <p role="status">{t(`card.mail.detail.${detail}`)}</p>;
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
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
                  <p>{earlier.place === "sent" && <span>{t("card.mail.detail.sent")} · </span>}{earlier.from} · <time dateTime={earlier.receivedAt}>{dateTime.format(new Date(earlier.receivedAt))}</time></p>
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
  const openingScroll = useRef<number | null>(null);
  return (
    <details className="mail-detail" onToggle={event => {
      if (event.target !== event.currentTarget) return;
      const expanded = event.currentTarget.open;
      if (expanded) openingScroll.current = window.scrollY;
      else if (openingScroll.current !== null) {
        window.scrollTo({ top: openingScroll.current, behavior: "instant" });
        openingScroll.current = null;
      }
      setOpen(expanded);
    }}>
      <summary>{t("card.mail.detail.read")}</summary>
      {open && <MailDetailBody key={mailKey} mailKey={mailKey} />}
    </details>
  );
}
