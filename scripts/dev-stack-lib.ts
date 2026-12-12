import { join } from "node:path";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { renderDeskExtras, type DeskExtras } from "./dev-stack-lanes";
import { STUDIO_AREA } from "./dev-stack-studio";

export const DEFAULT_PORT = 8790;

export const MIN_CORTEX_TAG = "v6.46.0";

export const CORTEX_ADAPTERS_TAG = "v0.3.0";

export function checkCortexMinimum(cortexDir: string, minTag: string = MIN_CORTEX_TAG): Checked<string> {
  const git = (...args: string[]) => spawnSync("git", ["-C", cortexDir, ...args], { encoding: "utf8" });
  const describe = git("describe", "--tags", "--always");
  const found = describe.status === 0 ? describe.stdout.trim() : "an unknown version";
  if (git("rev-parse", "--verify", "--quiet", `refs/tags/${minTag}^{commit}`).status !== 0) {
    return { ok: false, error: `CORTEX_DIR (${found}) has no tag ${minTag}, so its version is unknown: fetch tags in CORTEX_DIR (git -C ${cortexDir} fetch --tags).` };
  }
  if (git("merge-base", "--is-ancestor", minTag, "HEAD").status !== 0) {
    return { ok: false, error: `CORTEX_DIR is at ${found} but Threva needs ${minTag}: update CORTEX_DIR to ${minTag} or later.` };
  }
  return { ok: true, value: found };
}

export function provideCortex(cortexDir: string, stateDir: string, minTag: string = MIN_CORTEX_TAG): Checked<string> {
  const current = checkCortexMinimum(cortexDir, minTag);
  if (current.ok) return { ok: true, value: cortexDir };
  const git = (...args: string[]) => spawnSync("git", ["-C", cortexDir, ...args], { encoding: "utf8" });
  const hasTag = () => git("rev-parse", "--verify", "--quiet", `refs/tags/${minTag}^{commit}`);
  const fetchCommand = `git -C ${cortexDir} fetch --tags`;
  const cannot = (why: string): Checked<string> => ({ ok: false, error: `Threva needs Cortex ${minTag} or later and ${why}: run ${fetchCommand}, then bun run dev:stack again.` });
  const fetchRemote = (): string | undefined => {
    const branch = git("symbolic-ref", "--quiet", "--short", "HEAD").stdout.trim();
    const tracked = branch ? git("config", "--get", `branch.${branch}.remote`).stdout.trim() : "";
    if (tracked && tracked !== ".") return tracked;
    const remotes = git("remote").stdout.split("\n").map((r) => r.trim()).filter(Boolean);
    return remotes.includes("origin") ? "origin" : remotes[0];
  };
  let tag = hasTag();
  if (tag.status !== 0) {
    const remote = fetchRemote();
    if (!remote) return cannot("CORTEX_DIR has no remote to fetch from");
    if (git("fetch", "--no-tags", "--quiet", remote, `refs/tags/${minTag}:refs/tags/${minTag}`).status !== 0) return cannot("could not fetch tags into CORTEX_DIR");
    tag = hasTag();
    if (tag.status !== 0) return cannot("CORTEX_DIR has no such tag even after a fetch");
  }
  const tagCommit = tag.stdout.trim();
  const worktree = join(stateDir, `cortex-${minTag}`);
  if (existsSync(worktree)) {
    const head = spawnSync("git", ["-C", worktree, "rev-parse", "HEAD"], { encoding: "utf8" });
    if (head.status === 0 && head.stdout.trim() === tagCommit) return { ok: true, value: worktree };
    if (git("worktree", "remove", worktree).status !== 0) {
      return { ok: false, error: `The Cortex worktree ${worktree} is not at ${minTag} and has local changes or cannot be removed: commit or discard them, or remove it with git -C ${cortexDir} worktree remove --force ${worktree}, then bun run dev:stack again.` };
    }
  }
  git("worktree", "prune");
  const added = git("worktree", "add", "--detach", worktree, minTag);
  if (added.status !== 0) return cannot(`could not create a worktree at ${worktree}`);
  return { ok: true, value: worktree };
}

export function cortexCommand(bun: string, cortexDir: string, configFile: string, ...args: string[]): { cmd: string[]; cwd: string } {
  return { cmd: [bun, "src/cortex.ts", ...args, "--config", configFile], cwd: cortexDir };
}

export function cortexStartCommand(bun: string, cortexDir: string, configFile: string): { cmd: string[]; cwd: string } {
  return cortexCommand(bun, cortexDir, configFile, "start");
}

export interface DevStackPaths {
  cortexDir: string;
  adaptersDir: string;
  stateDir: string;
  uiDir: string;
  bun: string;
  port: number;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export function resolvePaths(
  env: Readonly<Record<string, string | undefined>>,
  repoDir: string,
  bun: string,
  exists: (path: string) => boolean,
): Checked<DevStackPaths> {
  const cortexDir = env.CORTEX_DIR;
  if (!cortexDir) return { ok: false, error: "Set CORTEX_DIR to a Cortex checkout that supports mc.ui.dir." };
  if (!exists(join(cortexDir, "src", "cortex.ts"))) return { ok: false, error: `CORTEX_DIR has no src/cortex.ts: ${cortexDir}` };
  const adaptersDir = env.CORTEX_ADAPTERS_DIR;
  if (!adaptersDir) return { ok: false, error: "Set CORTEX_ADAPTERS_DIR to a cortex-desk-adapters checkout." };
  if (!exists(join(adaptersDir, "bin", "desk-ics.ts"))) return { ok: false, error: `CORTEX_ADAPTERS_DIR has no bin/desk-ics.ts: ${adaptersDir}` };
  const home = env.HOME;
  const stateDir = env.THREVA_DEV_DIR ?? (home ? join(home, "work", "threva-dev") : undefined);
  if (!stateDir) return { ok: false, error: "Set THREVA_DEV_DIR to a directory for the dev stack's state." };
  const port = env.THREVA_DEV_PORT ? Number(env.THREVA_DEV_PORT) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 8767) {
    return { ok: false, error: "THREVA_DEV_PORT must be a free port from 1024 to 65535, and not 8767." };
  }
  return { ok: true, value: { cortexDir, adaptersDir, stateDir, uiDir: join(repoDir, "dist", "ui"), bun, port } };
}

const q = (s: string) => JSON.stringify(s);

export const ROUND_SLOTS: readonly string[] = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);

export const SAMPLE_MOVE = "cat > /dev/null; echo '{}'";

export function renderConfig(p: DevStackPaths, extras: DeskExtras = {}): string {
  return [
    "principal: {id: threva-dev}",
    "stack: {id: threva-dev/dev}",
    "agents:",
    "  - {id: assistant, displayName: Threva Dev, persona: ./assistant.md, presence: {}}",
    "claude: {}",
    "mc:",
    "  enabled: true",
    `  port: ${p.port}`,
    `  dbPath: ${q(join(p.stateDir, "data", "mission-control.db"))}`,
    `  ui: {dir: ${q(p.uiDir)}}`,
    "  desk:",
    "    enabled: true",
    `    areas: [{id: ${STUDIO_AREA.id}, label: ${STUDIO_AREA.label}}]`,
    "    sources:",
    `      - {id: calendar, command: [${q(p.bun)}, ${q(join(p.adaptersDir, "bin", "desk-ics.ts"))}, ${q(join(p.stateDir, "sample", "calendar.ics"))}]}`,
    `      - {id: sample-mail, command: [/bin/cat, ${q(join(p.stateDir, "sample", "mail.json"))}]}`,
    `    studio: {dir: ${q(join(p.stateDir, "studio"))}${extras.studioFiler ? `, filer: ${JSON.stringify(extras.studioFiler)}` : ""}}`,
    "    interruptions: {transport: none}",
    `    mailRounds: {slots: [${ROUND_SLOTS.map(q).join(", ")}]}`,
    `    mail: {actions: {move: [/bin/sh, -c, ${q(SAMPLE_MOVE)}]}}`,
    ...renderDeskExtras(extras),
    "",
  ].join("\n");
}

export function devEnv(stateDir: string, base: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && k !== "NATS_URL" && k !== "MC_CONFIG_PATH") env[k] = v;
  const home = join(stateDir, "home");
  return {
    ...env,
    HOME: home,
    CORTEX_CONFIG_DIR: join(stateDir, "config"),
    CORTEX_STATE_DIR: join(stateDir, "state"),
    CORTEX_DATA_DIR: join(stateDir, "data"),
    CORTEX_EVENTS_DIR: join(stateDir, "data", "events"),
    CORTEX_PROCESSES_DIR: join(stateDir, "data", "processes"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    XDG_DATA_HOME: join(home, ".local", "share"),
  };
}

const MIN = 60_000;

function icsTime(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function vevent(uid: string, start: number, end: number, summary: string, extra: string[] = []): string[] {
  return ["BEGIN:VEVENT", `UID:${uid}`, `DTSTART:${icsTime(start)}`, `DTEND:${icsTime(end)}`, `SUMMARY:${summary}`, ...extra, "END:VEVENT"];
}

export function renderCalendar(now: number): string {
  const slot = Math.floor(now / MIN) * MIN;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//threva-app//dev-stack//EN",
    ...vevent("design-review@example.org", slot - 50 * MIN, slot - 15 * MIN, "Design review", ["LOCATION:Room 2"]),
    ...vevent("budget-call@example.org", slot + 6 * MIN, slot + 36 * MIN, "Budget call with Ada", ["URL:https://meet.example.org/budget"]),
    ...vevent("team-sync@example.org", slot + 3 * 60 * MIN, slot + 3 * 60 * MIN + 30 * MIN, "Team sync", ["LOCATION:Room 1"]),
    ...vevent("week-six@example.org", slot + 5 * 24 * 60 * MIN, slot + 5 * 24 * 60 * MIN + 30 * MIN, "Day six planning"),
    ...vevent("week-seven@example.org", slot + 6 * 24 * 60 * MIN, slot + 6 * 24 * 60 * MIN + 30 * MIN, "Day seven review"),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function renderMail(now: number): string {
  const ago = (min: number) => new Date(now - min * MIN).toISOString();
  const mail = (id: string, name: string, address: string, subject: string, min: number, firstParagraph: string, headers?: Record<string, string>) => ({
    kind: "mail",
    id,
    from: { name, address },
    subject,
    receivedAt: ago(min),
    unread: true,
    firstParagraph,
    account: "example",
    ...(headers ? { headers } : {}),
  });
  return `${JSON.stringify(
    {
      items: [
        mail("budget-2027@example.org", "Ada Lovelace", "ada@example.org", "Budget for next year", 40, "Could you look at the budget draft before our call?"),
        mail("offsite@example.org", "Grace Hopper", "grace@example.org", "Offsite in March", 180, "Which of the two weeks works for your team?"),
        mail("invoice-1142@example.org", "Billing", "billing@example.net", "Invoice 1142", 600, "Your invoice for October is attached."),
        mail("parcel-77@parcel-notice.example", "Parcel Service", "notice@parcel-notice.example", "Your parcel is waiting", 90, "Confirm your address and pay the customs fee to release your parcel.", { replyTo: "claims@payments-desk.example" }),
        mail("weekly-48@news.example.com", "Weekly Digest", "digest@news.example.com", "This week in tooling", 300, "Ten links we liked this week.", { listId: "<weekly.news.example.com>", listUnsubscribe: "<https://news.example.com/unsubscribe?u=threva-dev>" }),
      ],
    },
    null,
    2,
  )}\n`;
}
