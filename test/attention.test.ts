import { expect, test } from "bun:test";
import { focusCommand, focusRequest } from "../src/ui/bar/focus";

test("focus requires one future local time and an explicit phase", () => {
  const command = "Focus on work until 19:30";
  const now = Date.parse("2026-12-19T17:00:00Z");
  const zone = "Europe/Zurich";
  expect(focusRequest(command, now, zone)).toEqual({ phase: "work", until: Date.parse("2026-12-19T18:30:00Z") });
  expect(focusRequest("Fokus auf Privat bis 21:30", now, zone)?.phase).toBe("personal");
  expect(focusRequest(command, now, "No/such")).toBeUndefined();
  for (const input of ["Focus on personal time", "Focus on work or personal until 22:00", "Focus on work until 17:59", "Focus on work until 25:00"]) {
    expect(focusCommand(input)).toBe(true);
    expect(focusRequest(input, now, zone)).toBeUndefined();
  }
  expect(focusCommand("Where should I focus on work?")).toBe(false);
  expect(focusCommand("Focus on work planning next week")).toBe(false);
  for (const time of ["2026-10-24T22:30:00Z", "2026-03-28T23:30:00Z"]) {
    expect(focusRequest("Focus on work until 02:30", Date.parse(time), zone)).toBeUndefined();
  }
});

test("the repeated-hour day still respects the service limit of 24 elapsed hours", () => {
  const now = Date.parse("2026-10-24T22:30:00Z");
  const zone = "Europe/Zurich";
  expect(focusRequest("Focus on work until 23:30", now, zone)?.until).toBe(now + 86400000);
  expect(focusRequest("Focus on work until 23:45", now, zone)).toBeUndefined();
});
