import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const baseUrl = process.env.THREVA_LOCAL_MODEL_URL;
const model = process.env.THREVA_LOCAL_MODEL ?? "";
const cortexDir = process.env.CORTEX_DIR;
const adaptersDir = process.env.CORTEX_ADAPTERS_DIR;
const live = baseUrl !== undefined && model !== "" && cortexDir !== undefined && adaptersDir !== undefined;
const TIMEOUT_MS = 240_000;

async function run(argv: string[], cwd: string, stdin = ""): Promise<{ code: number; stdout: string; stderr: string }> {
  const child = Bun.spawn(argv, { cwd, stdin: new TextEncoder().encode(stdin), stdout: "pipe", stderr: "pipe", env: { ...process.env, ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "" } });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, stdout, stderr };
}

async function inCortex(script: string, input: unknown): Promise<unknown> {
  const out = await run([process.execPath, "-e", script], cortexDir ?? "", JSON.stringify(input));
  if (out.code !== 0) throw new Error(`Cortex script exited ${out.code}: ${out.stderr.trim()}`);
  return JSON.parse(out.stdout);
}

const CLASSIFY = `
import { chatClassifier, validateAnswer } from "./src/surface/mc/desk/classify.ts";
const { config, request } = JSON.parse(await new Response(Bun.stdin.stream()).text());
const answer = await chatClassifier(config)(request, config.timeoutSeconds * 1000, "local");
const keys = new Set(request.meetings.map((m) => m.key));
console.log(JSON.stringify({ answer, validated: validateAnswer(answer, keys, false, request.mail.receivedAt) }));
`;

const PARSER_MESSAGES = `
import { parserMessages } from "./src/surface/mc/desk/parser-prompt.ts";
const req = JSON.parse(await new Response(Bun.stdin.stream()).text());
console.log(JSON.stringify(parserMessages(req)));
`;

interface Classified {
  validated: { category: string; deadline?: string; suspicious?: boolean } | null;
}

const mailFrom = (address: string, subject: string, firstParagraph: string) => ({
  config: { baseUrl, model, timeoutSeconds: 120, maxPerPass: 1, sourcePolicy: "local" },
  request: {
    sourcePolicy: "local",
    mail: { id: "m1", from: { name: "", address }, subject, firstParagraph, receivedAt: "2026-12-07T09:00:00+01:00" },
    meetings: [{ key: "cal:work:offsite", title: "Team offsite planning", start: "2026-12-15T10:00:00+01:00" }],
    vips: [],
    unimportant: ["@newsletter.example.com"],
    corrections: [],
    examples: [],
    examplesBasis: "none",
  },
});

describe.skipIf(!live)("a local OpenAI-compatible model behind Threva's Desk", () => {
  test("answers the mail classifier slot, without a key and inside Cortex's 600-token limit, with a classification Cortex accepts", async () => {
    const ask = (await inCortex(CLASSIFY, mailFrom("anna@example.org", "Workshop slides by Thursday?", "Hi, could you send me the slides for the crisis workshop by Thursday? We print on Friday morning."))) as Classified;
    expect(ask.validated).not.toBeNull();
    expect(["action", "reply"]).toContain(ask.validated?.category ?? "");
    expect(ask.validated?.suspicious).toBeUndefined();
    expect(ask.validated?.deadline ?? "").toStartWith("2026-12-1");

    const bulk = (await inCortex(CLASSIFY, mailFrom("digest@newsletter.example.com", "Your weekly digest", "Top stories this week, plus 20% off all plans until Sunday."))) as Classified;
    expect(bulk.validated?.category).toBe("bulk");
  }, TIMEOUT_MS);

  test("parses bar input through desk-parse in endpoint mode, without a key, into the parses the Claude path gives", async () => {
    const parse = async (text: string): Promise<unknown> => {
      const req = { text, now: "2026-11-30T09:00:00+01:00", timeZone: "Europe/Zurich", kinds: ["reminder", "note", "task", "goal", "calendar", "conversation"], maps: [{ ref: "example/demo#1", label: "Demo" }] };
      const messages = await inCortex(PARSER_MESSAGES, req);
      const out = await run([process.execPath, join(adaptersDir ?? "", "bin", "desk-parse.ts"), "--base-url", baseUrl ?? "", "--model", model], adaptersDir ?? "", JSON.stringify({ ...req, messages }));
      expect({ code: out.code, stderr: out.stderr }).toEqual({ code: 0, stderr: "" });
      return JSON.parse(out.stdout);
    };
    expect(await parse("Note: The demo room has a blue door.")).toEqual({ kind: "note", fields: { text: "The demo room has a blue door." } });
    expect(await parse("Create a task in Demo: prepare the launch checklist by 4 December 2026.")).toMatchObject({ kind: "task", fields: { map: "example/demo#1" } });
    expect(await parse("What should I consider when planning a launch?")).toEqual({ kind: "conversation", fields: { text: "What should I consider when planning a launch?" } });
  }, TIMEOUT_MS);
});
