import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PreparedUpdate } from "@the-metafactory/cortex/desk-api";
import { BriefingView } from "../src/ui/day/briefing-view";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { view, NOW } from "./fixtures/desk";

const sample: PreparedUpdate = {
  transition: "phase", processing: "snapshot", preparedAt: NOW, morningAt: NOW - 3600000,
  changes: [{ kind: "fact", key: "appointment", title: "Site visit", at: NOW + 1800000, previousAt: NOW }],
  held: [{ key: "a", title: "Order paper", reason: "focus" }, { key: "b", title: "Pay invoice", reason: "meeting" }],
  gaps: [],
};

function render(prepared?: PreparedUpdate, timeZone = "UTC") {
  return renderToStaticMarkup(<I18nProvider value={createI18n("en")}><BriefingView
    view={view({ prepared, timeZone })} now={NOW} queue={[]} onPull={() => {}} />
  </I18nProvider>);
}

test("scheduled updates keep the current Day visible and show only local facts", () => {
  for (const transition of ["overnight", "pre-wake", "appointment", "phase"] as const) {
    const html = render({ ...sample, transition });
    expect(html).toContain("Day briefing");
    expect(html).toContain("Local snapshot");
    expect(html).toContain("Site visit");
    expect(html).toContain("moved from");
    expect(html).toContain("held during focus");
    expect(html).toContain("held during a meeting");
  }
});

test("an incomplete comparison does not claim a change, and malformed data leaves the original briefing intact", () => {
  const gap = render({ ...sample, gaps: ["calendar A"] });
  expect(gap).toContain("calendar A");
  expect(gap).not.toContain("Site visit");
  const absent = render({ ...sample, morningAt: undefined });
  expect(absent).toContain("Morning comparison unavailable");
  expect(absent).not.toContain("Site visit");
  expect(render({ ...sample, preparedAt: NaN })).toBe(render());
  expect(render({ ...sample, preparedAt: NOW + 100 })).toBe(render());
});

test("a move between repeated Zurich clock times shows the two offsets", () => {
  const previousAt = Date.parse("2026-10-25T00:30:00Z");
  const at = Date.parse("2026-10-25T01:30:00Z");
  const html = render({ ...sample, changes: [{ ...sample.changes[0], previousAt, at }] }, "Europe/Zurich");
  expect(html).toMatch(/moved from .*GMT\+02:00 to .*GMT\+01:00/);
});
