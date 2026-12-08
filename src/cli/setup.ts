import { askModelName, askOptionalModelName, askUntil } from "./setup-prompts";
import { setupMail, type MailPlan } from "./setup-mail";
import { setupCalendar } from "./setup-calendar";
import { isAbsolute, join } from "node:path";
import { KEYCHAIN_SERVICE_PREFIX } from "./launch";
import { errorMessage, isNtfyTopicUrl } from "./text";

export const STACK_SLUG = "threva";
export const MC_PORT = 8767;
export const uiUrl = (port: number): string => `http://127.0.0.1:${port}/`;
export const ANTHROPIC_BASE_URL = "https://api.anthropic.com";
export const ANTHROPIC_SLOT_BASE_URL = "https://api.anthropic.com/v1";
export const ANTHROPIC_MODEL = "claude-haiku-5-5";
export const PARSER_MODEL = "haiku";
export const SWITCHED_OFF_BY_DEFAULT = "mail.ranked";
export const NATS_URL = "nats://127.0.0.1:4222";

const API_WAIT_ATTEMPTS = 30;
const API_WAIT_MS = 1000;
const FETCH_TIMEOUT_MS = 2000;

export interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

export interface SetupDeps {
  home: string;
  user: string;
  bunVersion: string;
  ask: (question: string, options?: { secret?: boolean }) => Promise<string>;
  say: (line: string) => void;
  which: (command: string) => string | null;
  readFile: (path: string) => string | null;
  writeFile: (path: string, text: string) => void;
  mkdir: (path: string) => void;
  mailProbe: (command: (config: string) => string[], text: string, env: Record<string, string>) => Promise<RunResult>;
  storeMailPassword: (input: string) => Promise<boolean>;
  writeMailConfig: (path: string, text: string) => void;
  adapter: (args: string[]) => Promise<RunResult>;
  security: (args: string[]) => Promise<RunResult>;
  brew: (args: string[]) => Promise<RunResult>;
  git: (args: string[], cwd: string) => Promise<RunResult>;
  validate: (cortexDir: string, pointer: string) => Promise<RunResult>;
  open: (url: string) => Promise<RunResult>;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
}

export type Provider =
  | { kind: "anthropic"; keyName: "ANTHROPIC_API_KEY" }
  | { kind: "openai-compatible"; keyName: "OPENAI_API_KEY" | null; baseUrl: string; chatModel: string; embeddingModel: string | null }
  | { kind: "claude-code" };

export interface EndpointSlot {
  baseUrl: string;
  model: string;
  apiKeyEnv?: string;
}

export interface CommandSlot {
  command: string[];
  sourcePolicy: "cloud";
}

export type ModelSlot = EndpointSlot | CommandSlot;

export interface DeskModels {
  parser: string[];
  classifier: ModelSlot;
  digest: ModelSlot;
  waiting: ModelSlot;
  filer: ModelSlot;
  embedder: EndpointSlot | null;
}

export interface ModelAdapters {
  bun: string;
  bin: string;
}

export interface StackPlan {
  sources: { id: string; command: string[] }[];
  mail: Omit<MailPlan, "sources">;
  ask?: Awaited<ReturnType<typeof setupCalendar>>["ask"];
  principal: string;
  uiDir: string;
  studioDir: string;
  provider: Provider;
  models: DeskModels;
  ntfyUrl: string | null;
  threvaBin: string;
  port: number;
  nats: string;
}

export interface SetupArgs {
  reconfigure: boolean;
  cortex: string | null;
  ui: string | null;
  port: number;
  nats: string | null;
}

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const SETUP_USAGE = "Usage: threva setup [--reconfigure] [--cortex <dir>] [--ui <dir>] [--port <port>] [--nats <url>]";

export function isNatsUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "nats:" && url.hostname !== "" && url.username === "" && url.password === "" && url.pathname === "" && url.search === "" && url.hash === "";
  } catch {
    return false;
  }
}

export function parseSetupArgs(argv: readonly string[]): Checked<SetupArgs> {
  const args: SetupArgs = { reconfigure: false, cortex: null, ui: null, port: MC_PORT, nats: null };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    const value = argv[i + 1];
    if (name === "--reconfigure") {
      args.reconfigure = true;
    } else if ((name === "--cortex" || name === "--ui") && value && !value.startsWith("--")) {
      args[name === "--cortex" ? "cortex" : "ui"] = value;
      i++;
    } else if (name === "--port" && value && /^\d+$/.test(value) && Number(value) >= 1024 && Number(value) <= 65535) {
      args.port = Number(value);
      i++;
    } else if (name === "--nats" && value && isNatsUrl(value)) {
      args.nats = value;
      i++;
    } else {
      return { ok: false, error: SETUP_USAGE };
    }
  }
  return { ok: true, value: args };
}

export interface StackPaths {
  dir: string;
  pointer: string;
  finished: string;
}

export function stackPaths(home: string): StackPaths {
  const dir = join(home, ".config", "metafactory", "cortex", STACK_SLUG);
  return { dir, pointer: join(dir, `${STACK_SLUG}.yaml`), finished: join(dir, ".setup-finished") };
}

export function principalId(user: string): string {
  const slug = user.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return slug === "" ? "threva" : slug;
}

export function bunMeetsEngines(cortexPackageJson: string | null, bunVersion: string): Checked<string> {
  let range: unknown;
  try {
    range = cortexPackageJson === null ? undefined : (JSON.parse(cortexPackageJson) as { engines?: { bun?: unknown } }).engines?.bun;
  } catch {
    range = undefined;
  }
  if (typeof range !== "string" || range.trim() === "") {
    return { ok: false, error: "The installed Cortex does not say which Bun it needs (engines.bun in its package.json). Reinstall Threva with brew reinstall threva." };
  }
  if (!Bun.semver.satisfies(bunVersion, range)) {
    return { ok: false, error: `Cortex needs Bun ${range}, and this Bun is ${bunVersion}. Run brew upgrade bun, then run threva setup again.` };
  }
  return { ok: true, value: range };
}

export function isLoopbackUrl(raw: string): boolean {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(raw).hostname);
  } catch {
    return false;
  }
}

export function isEndpointUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  } catch {
    return false;
  }
}

function inferenceBlock(provider: Provider): Record<string, unknown> {
  if (provider.kind === "anthropic") {
    return { providers: { anthropic: { protocol: "anthropic-messages", baseUrl: ANTHROPIC_BASE_URL, apiKey: `env:${provider.keyName}` } } };
  }
  if (provider.kind === "openai-compatible" && provider.keyName !== null) {
    return { providers: { "openai-compatible": { protocol: "openai-chat-completions", baseUrl: provider.baseUrl, apiKey: `env:${provider.keyName}` } } };
  }
  return {};
}

export function renderSystem(plan: StackPlan): string {
  const inference = inferenceBlock(plan.provider);
  const system = {
    claude: {},
    nats: { url: plan.nats, name: STACK_SLUG },
    ...(Object.keys(inference).length > 0 ? { inference } : {}),
  };
  return `${JSON.stringify(system, null, 2)}\n`;
}

export function modelWiring(provider: Provider, adapters: ModelAdapters, claudeOnPath: boolean): DeskModels {
  const command = (name: string, args: string[] = []): string[] => [adapters.bun, join(adapters.bin, `${name}.ts`), ...args];
  const endpoint = (baseUrl: string, model: string, keyName: string | null): EndpointSlot =>
    keyName === null ? { baseUrl, model } : { baseUrl, model, apiKeyEnv: `keychain:${keyName}` };
  const endpointParser = (baseUrl: string, model: string, keyName: string | null): string[] =>
    command("desk-parse", ["--base-url", baseUrl, "--model", model, ...(keyName === null ? [] : ["--key-env", keyName])]);
  const wire = (parser: string[], slot: ModelSlot, embedder: EndpointSlot | null = null): DeskModels =>
    ({ parser, classifier: slot, digest: slot, waiting: slot, filer: slot, embedder });
  if (provider.kind === "anthropic") {
    const slot = endpoint(ANTHROPIC_SLOT_BASE_URL, ANTHROPIC_MODEL, provider.keyName);
    const parser = claudeOnPath
      ? command("desk-parse", ["--model", PARSER_MODEL])
      : endpointParser(ANTHROPIC_SLOT_BASE_URL, ANTHROPIC_MODEL, provider.keyName);
    return wire(parser, slot);
  }
  if (provider.kind === "openai-compatible") {
    const slot = endpoint(provider.baseUrl, provider.chatModel, provider.keyName);
    const embedder = provider.embeddingModel === null ? null : endpoint(provider.baseUrl, provider.embeddingModel, provider.keyName);
    return wire(endpointParser(provider.baseUrl, provider.chatModel, provider.keyName), slot, embedder);
  }
  return wire(command("desk-parse", ["--model", PARSER_MODEL]), { command: command("desk-claude-json"), sourcePolicy: "cloud" });
}

function adaptersNeeded(provider: Provider, claudeOnPath: boolean): { path: string; message: string }[] {
  const bin = (name: string): string => join("bin", `${name}.ts`);
  const reinstall = "Reinstall Threva with brew reinstall threva.";
  const parserNeedsEndpoint = provider.kind === "openai-compatible" || (provider.kind === "anthropic" && !claudeOnPath);
  return [
    { path: bin("desk-parse"), message: `The installed bundle has no desk-parse adapter. ${reinstall}` },
    ...(parserNeedsEndpoint
      ? [{ path: join("src", "endpoint-parse.ts"), message: `The installed adapters cannot parse through an endpoint because they are older than v0.3.0. ${reinstall}` }]
      : []),
    ...(provider.kind === "claude-code"
      ? [{ path: bin("desk-claude-json"), message: `The installed bundle has no desk-claude-json adapter. ${reinstall}` }]
      : []),
  ];
}

export function renderStack(plan: StackPlan): string {
  const interruptions = plan.ntfyUrl
    ? { transport: "command", command: [plan.threvaBin, "ntfy", plan.ntfyUrl], notifications: true }
    : { transport: "none", notifications: true };
  const stack = {
    principal: { id: plan.principal },
    stack: { id: `${plan.principal}/${STACK_SLUG}` },
    agents: [{ id: "assistant", displayName: "Threva", persona: "./assistant.md", presence: {} }],
    mc: {
      enabled: true,
      port: plan.port,
      ui: { dir: plan.uiDir },
      desk: {
        ask: { ...plan.ask, parser: plan.models.parser },
        ...(plan.sources.length ? { sources: plan.sources } : {}),
        enabled: true,
        studio: { dir: plan.studioDir, filer: plan.models.filer },
        mail: {
          ...plan.mail,
          classifier: plan.models.classifier,
          digest: { model: plan.models.digest },
          waiting: { model: plan.models.waiting },
          ...(plan.models.embedder === null ? {} : { embedder: plan.models.embedder }),
          rules: { proposeAfter: 3 },
        },
        interruptions,
      },
    },
  };
  return `${JSON.stringify(stack, null, 2)}\n`;
}

export const POINTER_TEXT = "# Threva stack: Cortex reads system/ and stacks/ beside this file.\n";
export const PERSONA_TEXT = "# Threva\n\nYou are the assistant inside Threva, a local workspace.\n";

async function choose(deps: SetupDeps, claudeOnPath: boolean): Promise<Provider["kind"]> {
  const options: { kind: Provider["kind"]; label: string }[] = [
    { kind: "anthropic", label: "An Anthropic API key" },
    { kind: "openai-compatible", label: "An OpenAI-compatible endpoint, such as a local model server (base URL and key)" },
    ...(claudeOnPath ? [{ kind: "claude-code" as const, label: "Your Claude Code login" }] : []),
  ];
  deps.say("Which model should Threva use?");
  for (const [i, option] of options.entries()) deps.say(`  ${i + 1}. ${option.label}`);
  const n = options.length;
  const answer = await askUntil(deps, `Choose 1-${n}: `, (a) => /^\d+$/.test(a) && Number(a) >= 1 && Number(a) <= n, `Type a number from 1 to ${n}.`);
  return options[Number(answer) - 1].kind;
}

const isKey = (answer: string): boolean => answer !== "" && !/\s/.test(answer);

async function askProvider(deps: SetupDeps, claudeOnPath: boolean): Promise<{ provider: Provider; key: string | null }> {
  const kind = await choose(deps, claudeOnPath);
  if (kind === "claude-code") return { provider: { kind }, key: null };
  if (kind === "anthropic") {
    const key = await askUntil(deps, "Anthropic API key: ", isKey, "Paste the key on one line.", true);
    return { provider: { kind, keyName: "ANTHROPIC_API_KEY" }, key };
  }
  const baseUrl = await askUntil(deps, "Base URL (for example https://api.example.com/v1): ", isEndpointUrl, "Give an https URL, or http on 127.0.0.1 or localhost.");
  const local = isLoopbackUrl(baseUrl);
  const key = local
    ? await askUntil(deps, "API key (leave empty when the local server needs none): ", (a) => a === "" || isKey(a), "Paste the key on one line, or leave it empty.", true)
    : await askUntil(deps, "API key: ", isKey, "Paste the key on one line.", true);
  const chatModel = await askModelName(deps, "Chat model name: ");
  const embeddingModel = await askOptionalModelName(deps, "Embedding model name for similar mail (leave empty to skip): ");
  const keyName = key === "" ? null : "OPENAI_API_KEY";
  return { provider: { kind, keyName, baseUrl: baseUrl.replace(/\/+$/, ""), chatModel, embeddingModel }, key: key === "" ? null : key };
}

async function askPush(deps: SetupDeps): Promise<string | null> {
  deps.say("Threva can send interruptions to your phone with ntfy (https://ntfy.sh).");
  const answer = await askUntil(
    deps,
    "ntfy topic URL, for example https://ntfy.sh/your-topic (leave empty to skip): ",
    (a) => a === "" || isNtfyTopicUrl(a),
    "Give an https URL that ends in the topic name, or leave it empty.",
  );
  return answer === "" ? null : answer;
}

async function answersOn(deps: SetupDeps, port: number): Promise<boolean> {
  try {
    await deps.fetch(uiUrl(port), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    return true;
  } catch {
    return false;
  }
}

async function waitForApi(deps: SetupDeps, port: number): Promise<boolean> {
  for (let attempt = 0; attempt < API_WAIT_ATTEMPTS; attempt++) {
    try {
      const response = await deps.fetch(`${uiUrl(port)}api/desk/interruptions`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (response.ok) return true;
    } catch (err) {
      if (attempt === API_WAIT_ATTEMPTS - 1) deps.say(`Threva did not answer: ${errorMessage(err)}`);
    }
    await deps.sleep(API_WAIT_MS);
  }
  return false;
}

async function switchOffRankedMail(deps: SetupDeps, port: number): Promise<boolean> {
  try {
    const response = await deps.fetch(`${uiUrl(port)}api/desk/interruptions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: SWITCHED_OFF_BY_DEFAULT, on: false }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    return response.ok;
  } catch (err) {
    deps.say(`Threva did not take the interruption setting: ${errorMessage(err)}`);
    return false;
  }
}

function firstLine(result: RunResult): string {
  return (result.stderr || result.stdout).trim().split("\n")[0] ?? "";
}

export function writtenNats(systemText: string | null): string | null {
  if (systemText === null) return null;
  try {
    const url = (JSON.parse(systemText) as { nats?: { url?: unknown } }).nats?.url;
    return typeof url === "string" && isNatsUrl(url) ? url : null;
  } catch {
    return null;
  }
}

export function writtenPort(stackText: string | null): number | null {
  if (stackText === null) return null;
  try {
    const port = (JSON.parse(stackText) as { mc?: { port?: unknown } }).mc?.port;
    return typeof port === "number" ? port : null;
  } catch {
    return null;
  }
}

async function writeStack(deps: SetupDeps, paths: StackPaths, plan: StackPlan): Promise<Checked<null>> {
  for (const dir of [join(paths.dir, "system"), join(paths.dir, "stacks"), plan.studioDir]) deps.mkdir(dir);
  deps.writeFile(paths.pointer, POINTER_TEXT);
  deps.writeFile(join(paths.dir, "system", "system.yaml"), renderSystem(plan));
  deps.writeFile(join(paths.dir, "stacks", `${STACK_SLUG}.yaml`), renderStack(plan));
  deps.writeFile(join(paths.dir, "assistant.md"), PERSONA_TEXT);
  const gitInit = await deps.git(["init", "-q"], plan.studioDir);
  if (gitInit.status !== 0) return { ok: false, error: `git init failed in ${plan.studioDir}: ${firstLine(gitInit)}` };
  return { ok: true, value: null };
}

async function resolveInstall(args: SetupArgs, deps: SetupDeps): Promise<Checked<{ cortexDir: string; uiDir: string; prefix: string; libexec: string }>> {
  const prefixRun = await deps.brew(["--prefix"]);
  const prefix = prefixRun.stdout.trim();
  if (prefixRun.status !== 0 || prefix === "") return { ok: false, error: "Homebrew did not answer brew --prefix. Check that Homebrew is installed." };
  const libexec = join(prefix, "opt", "threva", "libexec");
  const cortexDir = args.cortex ?? join(libexec, "cortex");
  const uiDir = args.ui ?? join(libexec, "ui");
  if (deps.readFile(join(cortexDir, "src", "cortex.ts")) === null) return { ok: false, error: `No Cortex at ${cortexDir}. Reinstall with brew reinstall threva, or pass --cortex <dir>.` };
  if (deps.readFile(join(uiDir, "index.html")) === null) return { ok: false, error: `No Threva UI at ${uiDir}. Reinstall with brew reinstall threva, or pass --ui <dir>.` };
  return { ok: true, value: { cortexDir, uiDir, prefix, libexec } };
}

export async function setup(argv: readonly string[], deps: SetupDeps): Promise<number> {
  const parsed = parseSetupArgs(argv);
  if (!parsed.ok) {
    deps.say(parsed.error);
    return 2;
  }
  const install = await resolveInstall(parsed.value, deps);
  if (!install.ok) {
    deps.say(install.error);
    return 1;
  }
  const { cortexDir, uiDir, prefix, libexec } = install.value;

  const engines = bunMeetsEngines(deps.readFile(join(cortexDir, "package.json")), deps.bunVersion);
  if (!engines.ok) {
    deps.say(engines.error);
    return 1;
  }

  const paths = stackPaths(deps.home);
  const written = deps.readFile(paths.pointer) !== null;
  const finished = deps.readFile(paths.finished) !== null;
  if (finished && !parsed.value.reconfigure) {
    deps.say(`A Threva stack already exists at ${paths.dir}. Setup changed nothing. Run threva setup --reconfigure to set it up again.`);
    return 0;
  }
  const { port } = parsed.value;
  const nats = parsed.value.nats ?? (written ? writtenNats(deps.readFile(join(paths.dir, "system", "system.yaml"))) : null) ?? NATS_URL;
  const ownServicePort = written ? writtenPort(deps.readFile(join(paths.dir, "stacks", `${STACK_SLUG}.yaml`))) : null;
  if (ownServicePort !== port && (await answersOn(deps, port))) {
    deps.say(`Another program already answers on port ${port}, perhaps another Cortex. Stop it, or run threva setup --port <port> with a free port.`);
    return 1;
  }

  const bun = deps.which("bun");
  if (bun === null || !isAbsolute(bun)) {
    deps.say("Threva runs its adapters with Bun, and Bun is not on PATH. Reinstall Threva with brew reinstall threva.");
    return 1;
  }

  const claudeOnPath = deps.which("claude") !== null;
  const { provider, key } = await askProvider(deps, claudeOnPath);
  const adaptersBin = join(libexec, "adapters", "bin");
  const adaptersDir = join(libexec, "adapters");
  const missing = adaptersNeeded(provider, claudeOnPath).find((needed) => deps.readFile(join(adaptersDir, needed.path)) === null);
  if (missing !== undefined) {
    deps.say(missing.message);
    return 1;
  }
  if (provider.kind === "openai-compatible" && provider.keyName === null) {
    deps.say(`The model slots and the bar parser call ${provider.baseUrl} without a key.`);
  }
  if (provider.kind === "anthropic" && claudeOnPath) {
    deps.say("The bar parser runs desk-parse through your Claude Code login with model haiku. The four model slots use your Anthropic API key.");
  }
  const ntfyUrl = await askPush(deps);

  if (key !== null && provider.kind !== "claude-code" && provider.keyName !== null) {
    const stored = await deps.security(["add-generic-password", "-U", "-s", `${KEYCHAIN_SERVICE_PREFIX}${provider.keyName}`, "-a", deps.user, "-w", key]);
    if (stored.status !== 0) {
      deps.say(`The key could not be stored in the Keychain: ${firstLine(stored)}. Setup changed nothing.`);
      return 1;
    }
    deps.say(`Stored the key in the Keychain as ${KEYCHAIN_SERVICE_PREFIX}${provider.keyName}.`);
  }

  const studioDir = join(deps.home, ".local", "share", STACK_SLUG, "studio");
  const mail = await setupMail(libexec, deps.home, deps);
  if (!mail.ok) return 1;
  const calendar = await setupCalendar(prefix, deps);
  const { sources: mailSources, ...mailOptions } = mail.plan;
  const sources = [...(calendar.sources ?? []), ...mailSources];
  const models = modelWiring(provider, { bun, bin: adaptersBin }, claudeOnPath);
  const plan: StackPlan = { sources, mail: mailOptions, ask: calendar.ask, principal: principalId(deps.user), uiDir, studioDir, provider, models, ntfyUrl, threvaBin: join(prefix, "bin", "threva"), port, nats };
  const stack = await writeStack(deps, paths, plan);
  if (!stack.ok) {
    deps.say(stack.error);
    return 1;
  }
  deps.say(`Wrote the stack to ${paths.dir}.`);

  const validation = await deps.validate(cortexDir, paths.pointer);
  if (validation.status !== 0) {
    deps.say(`Cortex refused the stack config: ${firstLine(validation)}`);
    return 1;
  }

  const services: [string, string][] = [[written ? "restart" : "start", "threva"]];
  if (nats === NATS_URL) services.unshift(["start", "nats-server"]);
  else deps.say(`Threva uses the NATS server at ${nats}. Setup does not start one for it.`);
  for (const [verb, service] of services) {
    const started = await deps.brew(["services", verb, service]);
    if (started.status !== 0) {
      deps.say(`brew services could not ${verb} ${service}: ${firstLine(started)}`);
      return 1;
    }
  }

  if (!(await waitForApi(deps, port))) {
    deps.say(`Threva did not start. Run threva doctor --log ${join(prefix, "var", "log", "threva.log")} to see why.`);
    return 1;
  }
  if (!finished) {
    if (!(await switchOffRankedMail(deps, port))) deps.say("Other mail ranked for today still interrupts you. Switch it off under Interruptions.");
    deps.writeFile(paths.finished, `${new Date().toISOString()}\n`);
  }

  const url = uiUrl(port);
  const opened = await deps.open(url);
  if (opened.status !== 0) deps.say(`Open ${url} in your browser.`);
  deps.say(`Threva is running at ${url}`);
  return 0;
}
