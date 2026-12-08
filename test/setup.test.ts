import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { bunMeetsEngines, parseSetupArgs, principalId, setup, stackPaths } from "../src/cli/setup";
import { HOME, PREFIX, LIBEXEC, KEY, harness, stackDir, writtenText } from "./fixtures/setup";

const BUN = `${PREFIX}/bin/bun`;
const ADAPTERS = `${LIBEXEC}/adapters/bin`;
const parser = (...args: string[]) => [BUN, `${ADAPTERS}/desk-parse.ts`, ...args];
const anthropicSlot = { baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", apiKeyEnv: "keychain:ANTHROPIC_API_KEY" };
const stackOf = (h: ReturnType<typeof harness>) => JSON.parse(h.files.get(join(stackDir, "stacks", "threva.yaml")) ?? "");
const deskOf = (h: ReturnType<typeof harness>) => stackOf(h).mc.desk;
const expectSlots = (desk: Record<string, any>, slot: unknown) => {
  expect(desk.mail.classifier).toEqual(slot);
  expect(desk.mail.digest.model).toEqual(slot);
  expect(desk.mail.waiting.model).toEqual(slot);
  expect(desk.studio.filer).toEqual(slot);
};

describe("threva setup", () => {
  test("writes the config-split stack with the bundle defaults and stores the Anthropic key only in the Keychain", async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    expect(await setup([], h.deps)).toBe(0);

    expect(h.files.get(join(stackDir, "threva.yaml"))).toBeDefined();
    const system = JSON.parse(h.files.get(join(stackDir, "system", "system.yaml")) ?? "");
    expect(system.nats.url).toBe("nats://127.0.0.1:4222");
    expect(system.inference.providers.anthropic).toEqual({ protocol: "anthropic-messages", baseUrl: "https://api.anthropic.com", apiKey: "env:ANTHROPIC_API_KEY" });
    expect(system.discord).toBeUndefined();

    const stack = JSON.parse(h.files.get(join(stackDir, "stacks", "threva.yaml")) ?? "");
    expect(stack.stack.id).toBe("newcomer/threva");
    expect(stack.mc.ui.dir).toBe(`${LIBEXEC}/ui`);
    expect(stack.mc.desk.mail.rules.proposeAfter).toBe(3);
    expect(stack.mc.desk.interruptions).toEqual({ transport: "none", notifications: true });

    expect(writtenText(h.files)).not.toContain(KEY);
    expect(h.calls.find((c) => c.tool === "security")?.args).toEqual([
      "add-generic-password", "-U", "-s", "ai.meta-factory.cortex.cortex.ANTHROPIC_API_KEY", "-a", "Newcomer", "-w", KEY,
    ]);
  });

  test("starts the services, switches ranked mail off, then opens the UI", async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    await setup([], h.deps);
    const order = h.calls.filter((c) => c.tool === "brew" || c.tool === "open").map((c) => `${c.tool} ${c.args.join(" ")}`);
    expect(order).toEqual(["brew --prefix", "brew services start nats-server", "brew services start threva", "open http://127.0.0.1:8767/"]);
    expect(h.posts.map(({ body }) => JSON.parse(body))).toEqual([{ code: "mail.ranked", on: false }]);
  });

  test("an OpenAI-compatible endpoint writes its base URL and an env reference to its key", async () => {
    const h = harness({ answers: ["2", "https://llm.example.org/v1/", KEY, "gpt-6.1-sol", "", ""] });
    expect(await setup([], h.deps)).toBe(0);
    const system = JSON.parse(h.files.get(join(stackDir, "system", "system.yaml")) ?? "");
    expect(system.inference.providers["openai-compatible"]).toEqual({ protocol: "openai-chat-completions", baseUrl: "https://llm.example.org/v1", apiKey: "env:OPENAI_API_KEY" });
    expect(h.calls.find((c) => c.tool === "security")?.args).toContain("ai.meta-factory.cortex.cortex.OPENAI_API_KEY");
    expect(writtenText(h.files)).not.toContain(KEY);
  });

  test("the Anthropic key fills the four model slots and the parser uses the Claude CLI when it is installed", async () => {
    const h = harness({ answers: ["1", KEY, ""], claude: true });
    expect(await setup([], h.deps)).toBe(0);
    const desk = deskOf(h);
    expect(desk.ask.parser).toEqual(parser("--model", "haiku"));
    expectSlots(desk, anthropicSlot);
    expect(desk.mail.embedder).toBeUndefined();
    expect(desk.ruling).toBeUndefined();
    expect(h.said).toContain("The bar parser runs desk-parse through your Claude Code login with model haiku. The four model slots use your Anthropic API key.");
  });

  test("the Anthropic parser falls back to the endpoint when claude is not installed", async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    expect(await setup([], h.deps)).toBe(0);
    expect(deskOf(h).ask.parser).toEqual(parser("--base-url", "https://api.anthropic.com/v1", "--model", "claude-haiku-5-5", "--key-env", "ANTHROPIC_API_KEY"));
  });

  test("an OpenAI-compatible endpoint uses the chat model in the four slots and writes the embedder only when one is named", async () => {
    const without = harness({ answers: ["2", "https://llm.example.org/v1/", KEY, "gpt-6.1-sol", "", ""] });
    expect(await setup([], without.deps)).toBe(0);
    const slot = { baseUrl: "https://llm.example.org/v1", model: "gpt-6.1-sol", apiKeyEnv: "keychain:OPENAI_API_KEY" };
    const desk = deskOf(without);
    expectSlots(desk, slot);
    expect(desk.mail.embedder).toBeUndefined();
    expect(desk.ask.parser).toEqual(parser("--base-url", "https://llm.example.org/v1", "--model", "gpt-6.1-sol", "--key-env", "OPENAI_API_KEY"));

    const withEmbedder = harness({ answers: ["2", "https://llm.example.org/v1/", KEY, "gpt-6.1-sol", "text-embed-4", ""] });
    expect(await setup([], withEmbedder.deps)).toBe(0);
    expect(deskOf(withEmbedder).mail.embedder).toEqual({ baseUrl: "https://llm.example.org/v1", model: "text-embed-4", apiKeyEnv: "keychain:OPENAI_API_KEY" });
    expect(deskOf(withEmbedder).ruling).toBeUndefined();
  });

  test("a local model server on loopback without a key writes keyless slots and parser and stores nothing", async () => {
    const h = harness({ answers: ["2", "http://127.0.0.1:8300/v1", "", "qwen4-35b-a3b", "", ""] });
    expect(await setup([], h.deps)).toBe(0);
    const desk = deskOf(h);
    expectSlots(desk, { baseUrl: "http://127.0.0.1:8300/v1", model: "qwen4-35b-a3b" });
    expect(desk.ask.parser).toEqual(parser("--base-url", "http://127.0.0.1:8300/v1", "--model", "qwen4-35b-a3b"));
    expect(desk.mail.embedder).toBeUndefined();
    expect(JSON.parse(h.files.get(join(stackDir, "system", "system.yaml")) ?? "").inference).toBeUndefined();
    expect(h.calls.some((c) => c.tool === "security")).toBe(false);
    expect(h.said).toContain("The model slots and the bar parser call http://127.0.0.1:8300/v1 without a key.");
  });

  test("a local model server that needs a key keeps it, and a remote endpoint still requires one", async () => {
    const keyed = harness({ answers: ["2", "http://localhost:8300/v1", KEY, "qwen4-35b-a3b", "", ""] });
    expect(await setup([], keyed.deps)).toBe(0);
    expectSlots(deskOf(keyed), { baseUrl: "http://localhost:8300/v1", model: "qwen4-35b-a3b", apiKeyEnv: "keychain:OPENAI_API_KEY" });
    expect(keyed.calls.find((c) => c.tool === "security")?.args).toContain("ai.meta-factory.cortex.cortex.OPENAI_API_KEY");

    const remote = harness({ answers: ["2", "https://llm.example.org/v1", "", KEY, "gpt-6.1-sol", "", ""] });
    expect(await setup([], remote.deps)).toBe(0);
    expect(remote.said).toContain("Paste the key on one line.");
    expect(deskOf(remote).mail.classifier.apiKeyEnv).toBe("keychain:OPENAI_API_KEY");
  });

  test("an empty chat model name asks again and is never written", async () => {
    const h = harness({ answers: ["2", "https://llm.example.org/v1/", KEY, "", "gpt-6.1-sol", "", ""] });
    expect(await setup([], h.deps)).toBe(0);
    expect(h.said).toContain("Type the model name on one line.");
    expect(deskOf(h).mail.classifier.model).toBe("gpt-6.1-sol");
    expect(writtenText(h.files)).not.toContain('"model": ""');
  });

  test("the Claude Code login runs desk-claude-json in the four slots and the parser without an endpoint", async () => {
    const h = harness({ answers: ["3", ""], claude: true });
    expect(await setup([], h.deps)).toBe(0);
    const desk = deskOf(h);
    const slot = { command: [BUN, `${ADAPTERS}/desk-claude-json.ts`], sourcePolicy: "cloud" };
    expectSlots(desk, slot);
    expect(desk.ask.parser).toEqual(parser("--model", "haiku"));
    expect(desk.mail.embedder).toBeUndefined();
    expect(desk.ruling).toBeUndefined();
  });

  test("a bundle without Bun on PATH stops before it asks or writes anything", async () => {
    const h = harness({ answers: [] });
    h.deps.which = () => null;
    expect(await setup([], h.deps)).toBe(1);
    expect(h.said.at(-1)).toContain("Bun is not on PATH");
    expect(writtenText(h.files)).toBe("");
  });

  test("a bundle without the model adapters stops before it writes or stores anything", async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    h.files.delete(`${ADAPTERS}/desk-parse.ts`);
    expect(await setup([], h.deps)).toBe(1);
    expect(h.said.at(-1)).toContain("desk-parse adapter");
    expect(writtenText(h.files)).toBe("");
    expect(h.calls.some((c) => c.tool === "security")).toBe(false);
  });

  test("adapters older than v0.3.0 that cannot parse through an endpoint stop setup before it writes anything", async () => {
    const endpoint = harness({ answers: ["2", "https://llm.example.org/v1/", KEY, "gpt-6.1-sol", "", ""] });
    endpoint.files.delete(`${LIBEXEC}/adapters/src/endpoint-parse.ts`);
    expect(await setup([], endpoint.deps)).toBe(1);
    expect(endpoint.said.at(-1)).toBe("The installed adapters cannot parse through an endpoint because they are older than v0.3.0. Reinstall Threva with brew reinstall threva.");
    expect(writtenText(endpoint.files)).toBe("");
    expect(endpoint.calls.some((c) => c.tool === "security")).toBe(false);

    const anthropic = harness({ answers: ["1", KEY, ""] });
    anthropic.files.delete(`${LIBEXEC}/adapters/src/endpoint-parse.ts`);
    expect(await setup([], anthropic.deps)).toBe(1);
    expect(anthropic.said.at(-1)).toContain("older than v0.3.0");
    expect(writtenText(anthropic.files)).toBe("");
  });

  test("the Anthropic parser through the Claude CLI needs no endpoint support, so such a bundle still sets up", async () => {
    const h = harness({ answers: ["1", KEY, ""], claude: true });
    h.files.delete(`${LIBEXEC}/adapters/src/endpoint-parse.ts`);
    expect(await setup([], h.deps)).toBe(0);
    expect(deskOf(h).ask.parser).toEqual(parser("--model", "haiku"));
  });

  test("a Claude Code login without desk-claude-json adapter stops before it writes anything", async () => {
    const h = harness({ answers: ["3", ""], claude: true });
    h.files.delete(`${ADAPTERS}/desk-claude-json.ts`);
    expect(await setup([], h.deps)).toBe(1);
    expect(h.said.at(-1)).toBe("The installed bundle has no desk-claude-json adapter. Reinstall Threva with brew reinstall threva.");
    expect(writtenText(h.files)).toBe("");
  });

  test("offers the Claude Code login only when claude is on PATH, and stores nothing for it", async () => {
    const without = harness({ answers: ["3", "1", KEY, ""] });
    await setup([], without.deps);
    expect(without.said.some((line) => line.includes("Claude Code"))).toBe(false);
    expect(without.said).toContain("Type a number from 1 to 2.");

    const withClaude = harness({ answers: ["3", ""], claude: true });
    expect(await setup([], withClaude.deps)).toBe(0);
    expect(withClaude.calls.some((c) => c.tool === "security")).toBe(false);
    const system = JSON.parse(withClaude.files.get(join(stackDir, "system", "system.yaml")) ?? "");
    expect(system.inference).toBeUndefined();
  });

  test("an ntfy topic sets the command transport through threva ntfy", async () => {
    const h = harness({ answers: ["1", KEY, "http://ntfy.example.org/t", "https://ntfy.example.org/my-topic"] });
    expect(await setup([], h.deps)).toBe(0);
    const stack = JSON.parse(h.files.get(join(stackDir, "stacks", "threva.yaml")) ?? "");
    expect(stack.mc.desk.interruptions).toEqual({
      transport: "command",
      command: [`${PREFIX}/bin/threva`, "ntfy", "https://ntfy.example.org/my-topic"],
      notifications: true,
    });
  });

  test("a Bun older than Cortex's engines.bun stops before anything is written or stored", async () => {
    const h = harness({ answers: [], bun: "1.3.9" });
    expect(await setup([], h.deps)).toBe(1);
    expect(h.said.at(-1)).toBe("Cortex needs Bun >=1.4.4, and this Bun is 1.3.9. Run brew upgrade bun, then run threva setup again.");
    expect(writtenText(h.files)).toBe("");
    expect(h.calls.filter((c) => c.tool !== "brew")).toEqual([]);
  });

  test("an existing stack is left alone without --reconfigure, and says so", async () => {
    const h = harness({ answers: [], existing: true });
    expect(await setup([], h.deps)).toBe(0);
    expect(h.said.at(-1)).toBe(`A Threva stack already exists at ${stackDir}. Setup changed nothing. Run threva setup --reconfigure to set it up again.`);
    expect(h.files.get(stackPaths(HOME).pointer)).toBe("# old\n");
    expect(h.calls.map((c) => c.tool)).toEqual(["brew"]);
  });

  test("--reconfigure rewrites an existing stack, restarts the service and keeps the user's interruption switches", async () => {
    const h = harness({ answers: ["1", KEY, ""], existing: true });
    expect(await setup(["--reconfigure"], h.deps)).toBe(0);
    expect(h.files.get(stackPaths(HOME).pointer)).not.toBe("# old\n");
    expect(h.calls.filter((c) => c.tool === "brew").map((c) => c.args.join(" "))).toContain("services restart threva");
    expect(h.posts).toEqual([]);
  });

  test("a re-run after a setup that failed before the service answered finishes it as a fresh stack", async () => {
    const h = harness({ answers: ["1", KEY, ""], unfinished: true, portTaken: true });
    expect(await setup([], h.deps)).toBe(0);
    expect(h.calls.filter((c) => c.tool === "brew").map((c) => c.args.join(" "))).toContain("services restart threva");
    expect(h.posts.map((p) => p.body)).toEqual([JSON.stringify({ code: "mail.ranked", on: false })]);
    expect(h.files.get(stackPaths(HOME).finished)).toBeDefined();
  });

  test("a re-run on a different port than the unfinished stack still refuses a port another program answers on", async () => {
    const h = harness({ answers: [], unfinished: true, writtenPort: 9000, portTaken: true });
    expect(await setup([], h.deps)).toBe(1);
    expect(h.said.at(-1)).toContain("Another program already answers on port 8767");
    expect(h.posts).toEqual([]);
  });

  test("--reconfigure onto a taken port refuses before it asks anything", async () => {
    const h = harness({ answers: [], existing: true, portTaken: true });
    expect(await setup(["--reconfigure", "--port", "8795"], h.deps)).toBe(1);
    expect(h.said.at(-1)).toContain("Another program already answers on port 8795");
  });

  test("a setup whose service never answers leaves no finished marker", async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    h.deps.fetch = async () => {
      throw new TypeError("Unable to connect");
    };
    expect(await setup([], h.deps)).toBe(1);
    expect(h.files.get(stackPaths(HOME).finished)).toBeUndefined();
    expect(h.said.at(-1)).toContain("threva doctor --log");
  });

  test("another program on the port stops a fresh setup before it asks or writes anything", async () => {
    const h = harness({ answers: [], portTaken: true });
    expect(await setup([], h.deps)).toBe(1);
    expect(h.said.at(-1)).toBe("Another program already answers on port 8767, perhaps another Cortex. Stop it, or run threva setup --port <port> with a free port.");
    expect(writtenText(h.files)).toBe("");
    expect(h.posts).toEqual([]);
  });

  test("--port puts the stack and the browser on that port", async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    expect(await setup(["--port", "8795"], h.deps)).toBe(0);
    expect(JSON.parse(h.files.get(join(stackDir, "stacks", "threva.yaml")) ?? "").mc.port).toBe(8795);
    expect(h.calls.find((c) => c.tool === "open")?.args).toEqual(["http://127.0.0.1:8795/"]);
  });

  test("--nats points the stack at that NATS server and does not start Homebrew's nats-server on 4222", async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    expect(await setup(["--nats", "nats://127.0.0.1:4333", "--port", "8795"], h.deps)).toBe(0);
    const system = JSON.parse(h.files.get(join(stackDir, "system", "system.yaml")) ?? "");
    expect(system.nats.url).toBe("nats://127.0.0.1:4333");
    const brew = h.calls.filter((c) => c.tool === "brew").map((c) => c.args.join(" "));
    expect(brew).toEqual(["--prefix", "services start threva"]);
    expect(h.said).toContain("Threva uses the NATS server at nats://127.0.0.1:4333. Setup does not start one for it.");
  });

  test("--reconfigure without --nats keeps the NATS URL the stack already has", async () => {
    const h = harness({ answers: ["1", KEY, ""], existing: true, writtenNats: "nats://127.0.0.1:4333" });
    expect(await setup(["--reconfigure"], h.deps)).toBe(0);
    expect(JSON.parse(h.files.get(join(stackDir, "system", "system.yaml")) ?? "").nats.url).toBe("nats://127.0.0.1:4333");
    expect(h.calls.some((c) => c.tool === "brew" && c.args.join(" ") === "services start nats-server")).toBe(false);
  });

  test("a Keychain failure stops setup before the stack is written", async () => {
    const h = harness({ answers: ["1", KEY, ""], securityStatus: 1 });
    expect(await setup([], h.deps)).toBe(1);
    expect(writtenText(h.files)).toBe("");
    expect(h.said.at(-1)).toContain("Setup changed nothing.");
  });

  test("a config Cortex refuses stops before the services start", async () => {
    const h = harness({ answers: ["1", KEY, ""], validateStatus: 1 });
    expect(await setup([], h.deps)).toBe(1);
    expect(h.calls.some((c) => c.tool === "brew" && c.args[0] === "services")).toBe(false);
  });
});

describe("setup helpers", () => {
  test("a Cortex without engines.bun fails closed", () => {
    expect(bunMeetsEngines(JSON.stringify({}), "1.4.4").ok).toBe(false);
    expect(bunMeetsEngines(null, "1.4.4").ok).toBe(false);
    expect(bunMeetsEngines(JSON.stringify({ engines: { bun: ">=1.4.4" } }), "1.5.0").ok).toBe(true);
  });

  test("the principal id is a slug of the user name", () => {
    expect(principalId("Jane Doe")).toBe("jane-doe");
    expect(principalId("")).toBe("threva");
  });

  test("unknown arguments print the usage", () => {
    expect(parseSetupArgs(["--force"]).ok).toBe(false);
    expect(parseSetupArgs(["--port", "80"]).ok).toBe(false);
    expect(parseSetupArgs(["--cortex", "/x", "--reconfigure"])).toEqual({ ok: true, value: { reconfigure: true, cortex: "/x", ui: null, port: 8767, nats: null } });
  });

  test("--nats takes only a nats:// URL without credentials or a path", () => {
    expect(parseSetupArgs(["--nats", "nats://127.0.0.1:4333"])).toEqual({ ok: true, value: { reconfigure: false, cortex: null, ui: null, port: 8767, nats: "nats://127.0.0.1:4333" } });
    for (const bad of ["http://127.0.0.1:4333", "nats://u:p@127.0.0.1:4333", "nats://127.0.0.1:4333/x", "127.0.0.1:4333", "nats://"]) {
      expect(parseSetupArgs(["--nats", bad]).ok).toBe(false);
    }
    expect(parseSetupArgs(["--nats"]).ok).toBe(false);
  });
});
