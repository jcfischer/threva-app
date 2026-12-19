import { expect, test } from "bun:test";
import { weekPreviewResult, type WeekPreview } from "@desk/week-preview";
import { previewLeaves } from "../src/ui/week/preview-items";
import { previewFixture } from "./fixtures/week-preview";

test("a preview must match seven local dates and contain each candidate and proposed day once", () => {
  const { preview } = previewFixture();
  const suggestion = preview.suggestions[0];
  const valid = (patch: Partial<WeekPreview>) => weekPreviewResult({ ok: true, data: { ...preview, ...patch } }, preview.revision).ok;
  expect(valid({})).toBe(true);
  expect(valid({ revision: "b".repeat(64) })).toBe(false);
  expect(valid({ days: preview.days.slice(1) })).toBe(false);
  expect(valid({ days: [...preview.days].reverse() })).toBe(false);
  expect(valid({ endDate: preview.startDate })).toBe(false);
  expect(valid({ complete: true })).toBe(false);
  expect(valid({ held: [...preview.held, preview.held[0]] })).toBe(false);
  expect(valid({ held: [{ id: suggestion.id, reason: "blocked" }] })).toBe(false);
  expect(valid({ suggestions: [suggestion, { ...suggestion, id: "other" }] })).toBe(false);
  for (const date of ["2027-03-09", "2027-03-10", "2027-03-13", "2027-03-15"]) {
    expect(valid({ suggestions: [{ ...suggestion, date }] })).toBe(false);
  }
  const wed = preview.days[2];
  wed.missingSources = [{ source: "", reason: "calendar.event-unverified" }];
  expect(valid({})).toBe(true);
  wed.remainingMinutes = 60;
  expect(valid({})).toBe(false);
});

test("a suggestion needs its current visible leaf and matching duration", () => {
  const { preview, outline } = previewFixture();
  const draft = outline.outline.children[0].children[1];
  expect(previewLeaves(preview, outline)?.get("draft")?.task).toBe(draft);
  draft.estimateMinutes = 20;
  expect(previewLeaves(preview, outline)).toBeUndefined();
  draft.estimateMinutes = 30;
  draft.dueDate = preview.startDate;
  expect(previewLeaves(preview, outline)).toBeUndefined();
  delete draft.dueDate;
  outline.outline.children[0].done = true;
  expect(previewLeaves(preview, outline)).toBeUndefined();
});
