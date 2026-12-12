import { newRequestId } from "@desk/request-id";
import { useRef, useState } from "react";
import { pairDisplay } from "@desk/wall-pair";
import { useI18n } from "../i18n";

export function PairDisplay({ onPaired }: { onPaired: () => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  return <details className="wall-pair" onToggle={event => {
    if (!event.currentTarget.open && input.current) input.current.value = "";
  }}>
    <summary>{t("display.pair")}</summary>
    <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      if (!input.current || state === "busy") return;
      const code = input.current.value.trim();
      input.current.value = "";
      setState("busy");
      void pairDisplay(code, newRequestId()).then(ok => {
        if (ok) onPaired();
        else setState("failed");
      });
    }}>
      <label>{t("display.challenge")}<input ref={input} type="password" autoComplete="off" required disabled={state === "busy"} /></label>
      <button disabled={state === "busy"}>{t("display.pair")}</button>
      {state === "failed" && <p role="alert">{t("display.pairFailed")}</p>}
    </form>
  </details>;
}
