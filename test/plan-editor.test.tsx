import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanEditor, weeklyDraft } from "../src/ui/portfolio/plan-editor";
import { catalog, snapshot } from "./fixtures/balance";

function editor(targetBps: number, driftBps = 500) {
  const initial = weeklyDraft("P1");
  Object.assign(initial.periods[0].allocations[0], { targetBps, driftBps });
  return renderToStaticMarkup(<PlanEditor initial={initial} balance={snapshot.balance}
    projects={catalog.portfolio?.projects ?? []} preview={() => undefined} />);
}

test("draft explains the selected period, measure, recorded share and protected slots", () => {
  const html = editor(6000);
  expect(html).toContain("Start and end set the period");
  expect(html).toContain("Target is the share of that measure");
  expect(html).toContain("Actual is the recorded share");
  expect(html).toContain("Protected time sets aside");
});

test("invalid percentages have inline guidance and exact endpoints remain valid", () => {
  for (const html of [editor(10100), editor(5000.1), editor(6000, 25.5), editor(6000, -1)]) {
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Enter 0 to 100 with up to two decimal places.");
  }
  expect(editor(0, 10000)).not.toContain('aria-invalid="true"');
});
