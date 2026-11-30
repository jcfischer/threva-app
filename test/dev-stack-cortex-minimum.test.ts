import { readFileSync } from "node:fs";
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "../package.json";
import { checkCortexMinimum, cortexCommand, CORTEX_ADAPTERS_TAG, MIN_CORTEX_TAG, cortexStartCommand, provideCortex } from "../scripts/dev-stack-lib";

const dirs: string[] = [];
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "cortex-min-"));
  dirs.push(dir);
  return dir;
}
function git(dir: string, ...args: string[]): void {
  const r = Bun.spawnSync(["git", "-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.org", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
}
function commit(dir: string, name: string): void {
  writeFileSync(join(dir, name), name);
  git(dir, "add", ".");
  git(dir, "commit", "-m", name);
}
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("checkCortexMinimum", () => {
  test("starts when HEAD contains the tag", () => {
    const dir = repo();
    git(dir, "init", "-q");
    commit(dir, "a");
    git(dir, "tag", "v6.30.0");
    commit(dir, "b");
    expect(checkCortexMinimum(dir, "v6.30.0")).toEqual({ ok: true, value: expect.stringContaining("v6.30.0") });
  });

  test("refuses a checkout older than the tag, naming found and required", () => {
    const dir = repo();
    git(dir, "init", "-q");
    commit(dir, "a");
    git(dir, "tag", "v6.29.0");
    commit(dir, "b");
    git(dir, "tag", "v6.30.0");
    git(dir, "checkout", "-q", "v6.29.0");
    const r = checkCortexMinimum(dir, "v6.30.0");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("v6.29.0");
      expect(r.error).toContain("update CORTEX_DIR to v6.30.0 or later");
    }
  });

  test("fails closed when the tag is unknown", () => {
    const dir = repo();
    git(dir, "init", "-q");
    commit(dir, "a");
    const r = checkCortexMinimum(dir, "v6.30.0");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("fetch tags");
  });

  test("declares a release tag", () => {
    expect(MIN_CORTEX_TAG).toMatch(/^v\d+\.\d+\.\d+$/);
  });

  test("pins the published Cortex v6.38.0 release that carries the Desk model slots", () => {
    expect(manifest.devDependencies["@the-metafactory/cortex"]).toBe("github:the-metafactory/cortex#v6.38.0");
    expect(MIN_CORTEX_TAG).toBe("v6.38.0");
  });

  test("the default minimum refuses the older checkout and accepts the required tag", () => {
    const dir = repo();
    git(dir, "init", "-q");
    commit(dir, "before-thread-facts");
    git(dir, "tag", "v6.34.0");
    commit(dir, "with-thread-facts");
    git(dir, "tag", "v6.38.0");
    git(dir, "checkout", "-q", "v6.34.0");
    expect(checkCortexMinimum(dir).ok).toBe(false);
    git(dir, "checkout", "-q", "v6.38.0");
    expect(checkCortexMinimum(dir)).toEqual({ ok: true, value: "v6.38.0" });
  });
});

test("the e2e job checks out the Cortex and adapter tags the dev stack names, so raising MIN_CORTEX_TAG moves CI with it", () => {
  const workflow = readFileSync(join(import.meta.dir, "../.github/workflows/e2e.yml"), "utf8");
  expect(workflow).not.toMatch(/ref: v\d/);
  const versions = Bun.spawnSync(["bun", "scripts/stack-versions.ts"], { cwd: join(import.meta.dir, "..") }).stdout.toString();
  expect(versions).toBe(`cortex=${MIN_CORTEX_TAG}\nadapters=${CORTEX_ADAPTERS_TAG}\n`);
  expect(manifest.devDependencies["@the-metafactory/cortex"]).toEndWith(`#${MIN_CORTEX_TAG}`);
});

describe("provideCortex", () => {
  function snapshot(dir: string): string {
    const run = (...a: string[]) => Bun.spawnSync(["git", "-C", dir, ...a]).stdout.toString();
    return run("status", "--porcelain") + run("rev-parse", "--abbrev-ref", "HEAD") + run("rev-parse", "HEAD");
  }
  function upstreamAndClone(): { upstream: string; clone: string; state: string } {
    const upstream = repo();
    git(upstream, "init", "-q");
    commit(upstream, "a");
    git(upstream, "tag", "v6.29.0");
    const clone = repo();
    Bun.spawnSync(["git", "clone", "-q", upstream, clone]);
    commit(upstream, "b");
    git(upstream, "tag", "v6.30.0");
    return { upstream, clone, state: repo() };
  }

  test("fetches tags and runs the minimum tag from a worktree, leaving CORTEX_DIR as it was", () => {
    const { clone, state } = upstreamAndClone();
    const before = snapshot(clone);
    const r = provideCortex(clone, state, "v6.30.0");
    expect(r).toEqual({ ok: true, value: join(state, "cortex-v6.30.0") });
    if (r.ok) {
      expect(Bun.spawnSync(["git", "-C", r.value, "describe", "--tags"]).stdout.toString().trim()).toBe("v6.30.0");
      expect(checkCortexMinimum(r.value, "v6.30.0").ok).toBe(true);
      expect(cortexStartCommand("bun", r.value, "stack.yaml")).toEqual({ cmd: ["bun", "src/cortex.ts", "start", "--config", "stack.yaml"], cwd: join(state, "cortex-v6.30.0") });
      expect(cortexCommand("bun", r.value, "stack.yaml", "stop")).toEqual({ cmd: ["bun", "src/cortex.ts", "stop", "--config", "stack.yaml"], cwd: join(state, "cortex-v6.30.0") });
    }
    expect(snapshot(clone)).toBe(before);
    expect(provideCortex(clone, state, "v6.30.0")).toEqual({ ok: true, value: join(state, "cortex-v6.30.0") });
  });

  test("fetches from the configured remote when it is not called origin", () => {
    const upstream = repo();
    git(upstream, "init", "-q");
    commit(upstream, "a");
    git(upstream, "tag", "v6.29.0");
    const clone = repo();
    Bun.spawnSync(["git", "clone", "-q", "-o", "upstream", upstream, clone]);
    commit(upstream, "b");
    git(upstream, "tag", "v6.30.0");
    const state = repo();
    expect(provideCortex(clone, state, "v6.30.0")).toEqual({ ok: true, value: join(state, "cortex-v6.30.0") });
  });

  test("uses CORTEX_DIR as it is when it is at or past the minimum", () => {
    const { upstream, state } = upstreamAndClone();
    expect(provideCortex(upstream, state, "v6.30.0")).toEqual({ ok: true, value: upstream });
  });

  test("a failed fetch gives one line naming the tag and the command", () => {
    const dir = repo();
    git(dir, "init", "-q");
    commit(dir, "a");
    git(dir, "remote", "add", "origin", join(dir, "missing"));
    const r = provideCortex(dir, repo(), "v6.30.0");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.split("\n")).toHaveLength(1);
      expect(r.error).toContain("v6.30.0");
      expect(r.error).toContain(`git -C ${dir} fetch --tags`);
    }
  });

  test("keeps a stale worktree with local changes instead of deleting it", () => {
    const { clone, state } = upstreamAndClone();
    const first = provideCortex(clone, state, "v6.30.0");
    if (!first.ok) throw new Error(first.error);
    commit(first.value, "extra");
    writeFileSync(join(first.value, "scratch.txt"), "mine");
    const again = provideCortex(clone, state, "v6.30.0");
    expect(again.ok).toBe(false);
    expect(Bun.file(join(first.value, "scratch.txt")).size).toBeGreaterThan(0);
  });
});
