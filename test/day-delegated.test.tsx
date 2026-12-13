import { expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient } from "@desk/memory-client";
import type { DeskView, LiveWorkSnapshot } from "@desk/types";
import { DayView } from "../src/ui/app";
import { EMPTY_SESSION } from "../src/ui/queue/order";
import { mountDom } from "./fixtures/dom";
import { delegatedDesk, delegatedWork } from "./fixtures/delegated";
import { readyEmptySnapshot, uncoveredSnapshot } from "./fixtures/wall-live-work";

async function inspect(snapshot: LiveWorkSnapshot | null, check: (panel: HTMLElement) => void, view: DeskView = delegatedDesk, failed = false) {
  const { root, container, cleanup } = mountDom();
  const client = createMemoryClient();
  if (snapshot) client.seed("liveWork", { ok: true, data: snapshot });
  try {
    await act(async () => root.render(<DayView client={client} state={{ view, studio: null, error: failed ? { message: null } : null, refresh: () => {} }}
      session={EMPTY_SESSION} setSession={() => {}} now={delegatedWork.observedAt} />));
    const button = Array.from(container.querySelectorAll("button")).find(b => b.textContent === "Delegated work");
    expect(button).toBeDefined();
    expect(client.calls).toHaveLength(0);
    await act(async () => button!.click());
    const panel = container.querySelector<HTMLElement>('[aria-label="Delegated work"]');
    expect(panel).toBeTruthy();
    await act(async () => {
      for (const row of panel!.querySelectorAll("details")) {
        row.open = true;
        row.dispatchEvent(new window.Event("toggle"));
      }
    });
    check(panel!);
    await act(async () => button!.click());
    expect(container.contains(panel)).toBe(false);
    expect(client.calls.map(x => x.name)).toEqual(["liveWork"]);
  } finally {
    await cleanup();
  }
}

test("Day opens existing work, joins a waiting Ranger run to its card and returns without actions", async () => {
  await inspect(delegatedWork, panel => {
    for (const label of ["Prepare the preview", "The checkout is missing.", "Ask the owner", "Waiting for you", "Blocked", "Failed", "Working", "Demo worker", "Last evidence", "Dormant"]) {
      expect(panel.textContent).toContain(label);
    }
    expect(Array.from(panel.querySelectorAll("a"), a => a.href)).toEqual(["https://github.com/example/demo/issues/24"]);
    expect(panel.textContent).not.toContain("Succeeded");
  });
});

test("Day distinguishes unavailable reads, missing sources and an empty list", async () => {
  await inspect(null, panel => { expect(panel.textContent).toContain("Could not read delegated work"); });
  await inspect(uncoveredSnapshot, panel => {
    expect(panel.textContent).toContain("Ranger");
    expect(panel.textContent).not.toContain("No runs to show");
  });
  await inspect(readyEmptySnapshot, panel => { expect(panel.textContent).toContain("No runs to show"); });
});

test("a wait without a matching attention key cannot borrow an issue or its next step", async () => {
  await inspect({ ...delegatedWork, runs: [{ id: "q", sessionId: "sq", source: "ranger", state: "waiting", waitingOn: "principal", attentionKey: "ranger:example/demo#25" }] }, panel => {
    expect(panel.textContent).toContain("No reason was supplied");
    expect(panel.textContent).not.toContain("Ask the owner");
    expect(panel.querySelector("a")).toBeNull();
  });
});

function withheld(panel: HTMLElement) {
  expect(panel.textContent).toContain("Waiting for you");
  expect(panel.textContent).not.toContain("No reason was supplied");
  expect(panel.textContent).not.toContain("The checkout is missing.");
  expect(panel.textContent).not.toContain("Ask the owner");
  expect(panel.querySelector("a")).toBeNull();
}

test("a failed Desk refresh cannot turn a matching blocker into missing evidence", async () => {
  await inspect(delegatedWork, panel => {
    withheld(panel);
    expect(panel.textContent).toContain("Task details are unavailable");
  }, delegatedDesk, true);
});

test("a matching stale blocker never exposes old evidence or its issue link", async () => {
  await inspect(delegatedWork, panel => {
    withheld(panel);
    expect(panel.textContent).toContain("Task details are out of date");
  }, { ...delegatedDesk, items: delegatedDesk.items.map(item => ({ ...item, freshness: "stale" })) });
});
