import { describe, expect, test } from "bun:test";
import { legacyDirectory } from "../scripts/verify-wall-live";
import { journeys, parseArgs } from "../scripts/verify-ui-lib";
import { parseExploreArgs } from "../scripts/explore-ui-lib";

describe("verify:ui arguments", () => {
  test("runs the default journeys without dismissing a meeting when nothing is named", () => {
    const parsed = parseArgs([], { THREVA_DEV_PORT: "8791", THREVA_VERIFY_OUT: "out" });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.url).toBe("http://127.0.0.1:8791/");
    expect(parsed.value.out).toBe("out");
    expect(parsed.value.names).toEqual(["wall-acceptance", "search", "day", "desk", "topic", "notes", "week", "earlier", "tana", "everything", "shape-day", "start-day", "work-now"]);
  });

  test("runs the after-meeting dismissal only when explicitly named", () => {
    const parsed = parseArgs(["after-meeting"], {});
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.names).toEqual(["after-meeting"]);
  });

  test("runs the conversation journey only when named, because it needs a model lane", () => {
    const parsed = parseArgs(["conversation"], {});
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.names).toEqual(["conversation"]);
  });

  test("runs the conversations-list journey only when named, because it starts a conversation", () => {
    const parsed = parseArgs(["conversations-list"], {});
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.names).toEqual(["conversations-list"]);
    expect(parseArgs([], {})).toMatchObject({ ok: true, value: { names: expect.not.arrayContaining(["conversations-list"]) } });
  });

  test("runs the conversations-markdown journey only when named, because it starts a conversation", () => {
    const parsed = parseArgs(["conversations-markdown"], {});
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.names).toEqual(["conversations-markdown"]);
    expect(parseArgs([], {})).toMatchObject({ ok: true, value: { names: expect.not.arrayContaining(["conversations-markdown"]) } });
  });

  test("runs the conversation-stream journey only when named, because it needs a model lane", () => {
    const parsed = parseArgs(["conversation-stream"], {});
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.value.names).toEqual(["conversation-stream"]);
    expect(parseArgs([], {})).toMatchObject({ ok: true, value: { names: expect.not.arrayContaining(["conversation-stream"]) } });
  });

  test("takes named journeys, a URL and an output directory", () => {
    const parsed = parseArgs(["everything", "--url", "http://x/", "--out", "o"], {});
    expect(parsed).toEqual({ ok: true, value: { url: "http://x/", out: "o", names: ["everything"] } });
  });

  test("refuses an unknown journey and a flag without a value", () => {
    for (const name of ["mail", "relations"]) expect(parseArgs([name], {})).toEqual({ ok: false, error: `Unknown journey "${name}". Journeys: ${Object.keys(journeys).join(", ")}.` });
    expect(parseArgs(["--out"], {})).toEqual({ ok: false, error: "--out needs a value." });
  });
});

describe("explore:ui arguments", () => {
  test("defaults to the Threva spec for three minutes on the dev port", () => {
    expect(parseExploreArgs([], { THREVA_DEV_PORT: "8791" })).toEqual({
      ok: true,
      value: { url: "http://127.0.0.1:8791/", spec: "explore/threva.ts", timeLimit: "3m", out: ".verify/explore" },
    });
  });

  test("refuses a time limit without a unit and an unknown option", () => {
    expect(parseExploreArgs(["--time-limit", "90"], {})).toEqual({ ok: false, error: '--time-limit takes a number with s, m, h or d, not "90".' });
    expect(parseExploreArgs(["--headed", "x"], {}).ok).toBe(false);
  });
});

describe("wall-live sample stack", () => {
  const env = { THREVA_WALL_LIVE: "v1" };
  const args = ["wall-live", "--url", "http://127.0.0.1:18790/"];

  test("legacy proof accepts 404 or a successful HTML fallback and rejects server errors", () => {
    expect(legacyDirectory(404)).toBe(true);
    expect(legacyDirectory(200, "text/html; charset=utf-8")).toBe(true);
    expect(legacyDirectory(200, "application/json")).toBe(false);
    expect(legacyDirectory(200, "text/html-error")).toBe(false);
    expect(legacyDirectory(200)).toBe(false);
    for (const status of [302, 403, 500, 503]) expect(legacyDirectory(status, "text/html")).toBe(false);
  });

  test("only acceptance and the live compatibility probe are Wall journeys", () => {
    expect(Object.keys(journeys).filter(name => name.startsWith("wall")).sort()).toEqual(["wall-acceptance", "wall-live"]);
  });

  test("requires explicit isolated loopback and expected capability", () => {
    expect(parseArgs(["wall-live"], env).ok).toBe(false);
    expect(parseArgs(args, {}).ok).toBe(false);
    expect(parseArgs(args, { THREVA_WALL_LIVE: "unknown" }).ok).toBe(false);
    expect(parseArgs([...args, "day"], env).ok).toBe(false);
    for (const target of ["http://127.0.0.1:8767/", "http://localhost:8767/", "http://127.0.0.1:8790/?data", "https://example.org/"]) {
      expect(parseArgs(["wall-live", "--url", target], env).ok).toBe(false);
    }
  });

  test("runs only when named on either sample stack", () => {
    for (const mode of ["legacy", "v1"]) {
      const settings = { THREVA_WALL_LIVE: mode };
      expect(parseArgs(args, settings)).toMatchObject({ ok: true, value: { names: ["wall-live"] } });
      expect(parseArgs([], settings)).toMatchObject({ ok: true, value: { names: expect.not.arrayContaining(["wall-live"]) } });
    }
  });
});
