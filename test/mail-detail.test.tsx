import { expect, test } from "bun:test";
import { act } from "react";
import type { DeskMailDetailResponse } from "@the-metafactory/cortex/desk-api";
import { createMemoryClient } from "@desk/memory-client";
import { QueueContext } from "../src/ui/cards/act";
import { MailDetail } from "../src/ui/cards/mail-detail";
import { mountDom } from "./fixtures/dom";

const key = "mail:reply@example.org";
const current = {
  messageId: "reply@example.org", from: "reader@example.org", place: "inbox",
  receivedAt: "2026-12-15T09:00:00Z", text: "Thanks for the draft.\n\nPlease revise the estimates in section two.",
  quoted: "> Here is the draft.", truncated: true,
} as const;

async function readDetail(answer: DeskMailDetailResponse, status: number, verify: (container: HTMLElement) => void) {
  const { root, container, cleanup } = mountDom();
  const client = createMemoryClient();
  client.seed("mail.detail", status === 200 ? { ok: true, data: answer } : { ok: false, status, message: null, body: answer });
  try {
    await act(async () => {
      root.render(<QueueContext.Provider value={{ client, refresh: () => {} }}><MailDetail mailKey={key} /></QueueContext.Provider>);
    });
    expect(client.calls).toEqual([]);
    await act(async () => {
      const disclosure = container.querySelector("details")!;
      disclosure.open = true;
      disclosure.dispatchEvent(new window.Event("toggle"));
    });
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]).toMatchObject({ name: "mail.detail", args: [key, expect.any(AbortSignal)] });
    verify(container);
  } finally {
    await cleanup();
  }
}

test("mail detail keeps body breaks and separates quoted text and verified Sent correspondence", async () => {
  await readDetail({
    status: "found", current, historyLimited: true,
    prior: [{ ...current, status: "found", place: "sent", text: "Here is the draft.", messageId: "draft@example.org", truncated: false }],
  }, 200, container => {
    expect(container.querySelector(".mail-detail-text")?.textContent).toBe(current.text);
    expect(container.querySelector("[role=status]")?.textContent).toBe("Only part of this message is available.");
    const quoted = container.querySelector("details details")!;
    expect(quoted.hasAttribute("open")).toBe(false);
    expect(quoted.querySelector("blockquote")?.textContent).toBe(current.quoted);
    expect(container.textContent).toContain("Earlier correspondence");
    expect(container.textContent).toContain("Sent");
  });
});

test.each([
  [{ status: "unknown" }, 409, "The message is unavailable."],
  [{ status: "missing" }, 404, "The message is unavailable."],
  [{ status: "failed" }, 502, "The message could not be read."],
] as const)("mail detail handles %s", async (answer, status, message) => {
  await readDetail(answer, status, container => {
    expect(container.querySelector("[role=status]")?.textContent).toBe(message);
    expect(container.querySelector(".mail-detail-text")).toBeNull();
  });
});
