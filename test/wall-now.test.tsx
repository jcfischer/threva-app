import { expect, test } from "bun:test";
import { act, type ComponentProps } from "react";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { WallNow } from "../src/ui/wall/now";
import { NOW } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";
import { CHOICE_CONTEXT, FIRST_CHOICE, LONG_CHOICE, wallDay } from "./fixtures/wall-now";

const i18n = createI18n("en");
const snapshot = (selection: Parameters<typeof wallDay>[1], revision: number) => ({
  status: "ready" as const,
  data: wallDay(NOW, selection, revision),
  lastSuccess: NOW,
});

test("Now follows manual selections before returning to the automatic suggestion", async () => {
  const dom = mountDom();
  const render = (myDay: ComponentProps<typeof WallNow>["myDay"]) => act(async () => {
    dom.root.render(<I18nProvider value={i18n}><WallNow myDay={myDay} /></I18nProvider>);
  });
  try {
    await render(snapshot({ kind: "manual", id: "invite" }, 1));
    expect(dom.container.querySelector("h3")?.textContent).toBe(FIRST_CHOICE);
    expect(dom.container.querySelector(".wall-now-context")?.textContent).toBe("Workshop");

    await render(snapshot({ kind: "manual", id: "review" }, 2));
    expect(dom.container.querySelector("h3")?.textContent).toBe(LONG_CHOICE);
    expect(dom.container.querySelector(".wall-now-context")?.textContent).toBe(CHOICE_CONTEXT);
    expect(dom.container.textContent).not.toContain(FIRST_CHOICE);
    expect(dom.container.textContent).not.toContain(i18n.t("wall.now.suggested"));

    await render(snapshot({ kind: "automatic" }, 3));
    expect(dom.container.querySelector("h3")?.textContent).toBe(FIRST_CHOICE);
    expect(dom.container.querySelector(".wall-now-context")?.textContent).toBe("Workshop");
    expect(dom.container.textContent).toContain(i18n.t("wall.now.suggested"));
    expect(dom.container.textContent).not.toContain(i18n.t("wall.now.calendarUnknown"));
    expect(dom.container.textContent).not.toContain(LONG_CHOICE);

    const unverified = snapshot({ kind: "automatic" }, 4);
    const [, item] = unverified.data.items;
    unverified.data.work.confirmedIds = [];
    unverified.data.now = {
      ...unverified.data.now,
      gap: { kind: "unknown", reasons: [{ code: "calendar.no-coverage" }] },
      next: { kind: "unverified", item, reason: { code: "day.fit-unverified" } },
    };
    await render(unverified);
    expect(dom.container.querySelector("h3")?.textContent).toBe(LONG_CHOICE);
    expect(dom.container.querySelector(".wall-now-context")?.textContent).toBe(CHOICE_CONTEXT);
    expect(dom.container.textContent).toContain(i18n.t("wall.now.suggested"));
    expect(dom.container.textContent).toContain(i18n.t("wall.now.calendarUnknown"));
  } finally {
    await dom.cleanup();
  }
});

test("Now distinguishes a missing source and an unresolved choice from an empty selection", async () => {
  const dom = mountDom();
  const empty = snapshot({ kind: "automatic" }, 6);
  empty.data.now.next = { kind: "none", reason: { code: "day.no-task" } };
  const cases = [
    [{ status: "checking", data: null, lastSuccess: null }, "wall.now.checking"],
    [{ status: "unavailable", data: null, lastSuccess: NOW }, "wall.now.offline"],
    [snapshot({ kind: "unavailable", id: "invite", reason: "Completed" }, 4), "wall.now.unavailable"],
    [snapshot({ kind: "manual", id: "unknown" }, 5), "wall.now.unavailable"],
    [empty, "wall.now.empty"],
  ] as const satisfies readonly [ComponentProps<typeof WallNow>["myDay"], Parameters<typeof i18n.t>[0]][];
  try {
    for (const [myDay, message] of cases) {
      await act(async () => dom.root.render(<I18nProvider value={i18n}><WallNow myDay={myDay} /></I18nProvider>));
      expect(dom.container.textContent).toBe(i18n.t(message));
      expect(dom.container.querySelector("h3")).toBeNull();
    }
  } finally {
    await dom.cleanup();
  }
});
