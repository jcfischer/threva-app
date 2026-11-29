import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctor, launch, type LaunchDeps } from "../src/cli/launch";

const fixtures: string[] = [];

afterEach(() => {
  for (const dir of fixtures.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function rig(config: string, over: Partial<LaunchDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "threva-launch-"));
  fixtures.push(dir);
  const pointer = join(dir, "threva.yaml");
  mkdirSync(join(dir, "system"));
  mkdirSync(join(dir, "stacks"));
  writeFileSync(pointer, "# Cortex reads system/ and stacks/ beside this file.\n");
  writeFileSync(join(dir, "system", "system.yaml"), config);
  const argv = ["--config", pointer, "--cortex", "/c", "--log", "/l/threva.log"];
  const lines: string[] = [];
  const securityCalls: string[][] = [];
  const execCalls: { command: string[]; env: Record<string, string> }[] = [];
  const deps: LaunchDeps = {
    env: { PATH: "/bin" },
    user: "jane",
    now: () => new Date("2026-11-15T10:00:00Z"),
    readConfig: (path) => readFileSync(path, "utf8"),
    security: (args) => {
      securityCalls.push(args);
      return Promise.resolve({ status: 0, stdout: "sk-secret\n" });
    },
    validate: () => Promise.resolve({ ok: true, output: "" }),
    exec: (command, env) => {
      execCalls.push({ command, env });
    },
    appendLog: (_path, line) => void lines.push(line),
    ...over,
  };
  return { deps, lines, securityCalls, execCalls, dir, pointer, argv };
}

function expectNoLaunchEffects(r: ReturnType<typeof rig>): void {
  expect(r.execCalls).toHaveLength(0);
  expect(r.securityCalls).toHaveLength(0);
}

describe("threva launch", () => {
  test("a standalone config reaches Cortex validation without split directories", async () => {
    for (const ok of [true, false]) {
      const validated: string[] = [];
      const r = rig("", {
        validate: (_cortex, pointer) => {
          validated.push(pointer);
          return Promise.resolve({ ok, output: "standalone validation error" });
        },
      });
      rmSync(join(r.dir, "system"), { recursive: true });
      rmSync(join(r.dir, "stacks"), { recursive: true });
      writeFileSync(r.pointer, "apiKey: env:THREVA_ANTHROPIC_KEY\n");
      expect(await launch(r.argv, r.deps)).toBe(ok ? 0 : 1);
      expect(validated).toEqual([r.pointer]);
      if (ok) {
        expect(r.execCalls[0]?.env.THREVA_ANTHROPIC_KEY).toBe("sk-secret");
      } else {
        expectNoLaunchEffects(r);
        expect(r.lines.join("\n")).toContain("standalone validation error");
      }
    }
  });

  test("comments and mapping keys do not request Keychain secrets", async () => {
    const r = rig([
      "# apiKey: env:OLD_PROVIDER_KEY",
      "apiKey: env:THREVA_ANTHROPIC_KEY # env:INLINE_COMMENT_KEY",
      '"env:MAPPING_KEY": true',
      'nested: [{apiKey: "env:NESTED_KEY"}]',
    ].join("\n"));
    writeFileSync(r.pointer, "# env:POINTER_COMMENT_KEY\n");
    writeFileSync(join(r.dir, "stacks", "threva.yaml"), "# env:STACK_COMMENT_KEY\n");
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls.map((args) => args[2])).toEqual([
      "ai.meta-factory.cortex.cortex.THREVA_ANTHROPIC_KEY",
      "ai.meta-factory.cortex.cortex.NESTED_KEY",
    ]);
    expect(r.execCalls[0]?.env.OLD_PROVIDER_KEY).toBeUndefined();
  });

  test("starts Cortex with the Keychain key in its environment", async () => {
    const r = rig("inference:\n  providers:\n    a: {apiKey: env:THREVA_ANTHROPIC_KEY}\n");
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls[0]).toEqual([
      "find-generic-password", "-s", "ai.meta-factory.cortex.cortex.THREVA_ANTHROPIC_KEY", "-a", "jane", "-w",
    ]);
    expect(r.execCalls[0]?.command).toEqual(["bun", "/c/src/cortex.ts", "start", "--config", r.pointer]);
    expect(r.execCalls[0]?.env.THREVA_ANTHROPIC_KEY).toBe("sk-secret");
    expect(r.lines.join("\n")).not.toContain("sk-secret");
  });

  test("prose and malformed references do not request or export Keychain secrets", async () => {
    for (const value of [
      "Requires env:OLD_PROVIDER_KEY for migration",
      "Bearer env:AUTH_KEY",
      "env:SUFFIX_KEY is needed",
      "env:PUNCTUATION_KEY.invalid",
      "env:FIRST_KEY env:SECOND_KEY",
      "env:MULTILINE_KEY\ncontinued prose",
      "env:1INVALID_KEY",
    ]) {
      const r = rig(`description: ${JSON.stringify(value)}\n`);
      expect(await launch(r.argv, r.deps)).toBe(0);
      expect(r.securityCalls).toEqual([]);
      expect(r.execCalls[0]?.env).toEqual({ PATH: "/bin" });
    }
  });

  test("whole-value references accept Cortex environment variable identifiers", async () => {
    const keys = ["THREVA_ANTHROPIC_KEY", "threva_provider_key", "_Threva_key2"];
    const r = rig(`credentials: ${JSON.stringify(keys.map((key) => `env:${key}`))}\n`);
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls.map((args) => args[2])).toEqual(
      keys.map((key) => `ai.meta-factory.cortex.cortex.${key}`),
    );
    for (const key of keys) expect(r.execCalls[0]?.env[key]).toBe("sk-secret");
  });

  test("exports keys across both stack directories and reads repeated names once", async () => {
    const r = rig("apiKey: env:THREVA_ANTHROPIC_KEY\n");
    writeFileSync(join(r.dir, "system", "extra.yaml"), "apiKey: env:THREVA_SECOND_KEY\n");
    writeFileSync(join(r.dir, "stacks", "threva.yaml"), "apiKey: env:THREVA_ANTHROPIC_KEY\nother: env:THREVA_THIRD_KEY\n");
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls.map((args) => args[2]).sort()).toEqual([
      "ai.meta-factory.cortex.cortex.THREVA_ANTHROPIC_KEY",
      "ai.meta-factory.cortex.cortex.THREVA_SECOND_KEY",
      "ai.meta-factory.cortex.cortex.THREVA_THIRD_KEY",
    ]);
    for (const key of ["THREVA_ANTHROPIC_KEY", "THREVA_SECOND_KEY", "THREVA_THIRD_KEY"]) {
      expect(r.execCalls[0]?.env[key]).toBe("sk-secret");
    }
  });

  test("scans only direct YAML files", async () => {
    const r = rig("claude: {}\n");
    writeFileSync(join(r.dir, "system", "ignored.txt"), "apiKey: env:IGNORED_KEY");
    mkdirSync(join(r.dir, "stacks", "nested"));
    writeFileSync(join(r.dir, "stacks", "nested", "ignored.yaml"), "apiKey: env:NESTED_KEY");
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls).toHaveLength(0);
  });

  test("an unreadable stack directory stops launch and names the directory", async () => {
    for (const name of ["system", "stacks"]) {
      const r = rig("claude: {}\n");
      const dir = join(r.dir, name);
      rmSync(dir, { recursive: true });
      writeFileSync(dir, "not a directory");
      expect(await launch(r.argv, r.deps)).toBe(1);
      expectNoLaunchEffects(r);
      expect(r.lines.join("\n")).toContain(dir);
    }
  });

  test("an absent optional stack directory does not prevent launch", async () => {
    const r = rig("claude: {}\n");
    const dir = join(r.dir, "stacks");
    rmSync(dir, { recursive: true });
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls).toHaveLength(0);
    expect(r.execCalls).toHaveLength(1);
  });

  test("an unreadable YAML file stops launch without logging the filesystem error", async () => {
    for (const result of ["missing", "throws"]) {
      const r = rig("apiKey: env:THREVA_ANTHROPIC_KEY");
      const path = join(r.dir, "stacks", "threva.yaml");
      writeFileSync(path, "other: env:THREVA_SECOND_KEY");
      r.deps.readConfig = (file) => {
        if (file !== path) return readFileSync(file, "utf8");
        if (result === "missing") return null;
        throw new Error("synthetic-private-value");
      };
      expect(await launch(r.argv, r.deps)).toBe(1);
      expectNoLaunchEffects(r);
      expect(r.lines.join("\n")).toContain(path);
      expect(r.lines.join("\n")).not.toContain("synthetic-private-value");
    }
  });

  test("invalid YAML names the config without logging its contents", async () => {
    for (const file of ["threva.yaml", "system/system.yaml", "stacks/threva.yaml"]) {
      const r = rig("apiKey: env:THREVA_ANTHROPIC_KEY");
      const path = join(r.dir, file);
      writeFileSync(path, "apiKey: [synthetic-private-value\n");
      expect(await launch(r.argv, r.deps)).toBe(1);
      expectNoLaunchEffects(r);
      expect(r.lines.join("\n")).toContain(path);
      expect(r.lines.join("\n")).toContain("YAML syntax");
      expect(r.lines.join("\n")).not.toContain("synthetic-private-value");
    }
  });

  test("keeps pointer references and inherited environment values", async () => {
    const r = rig("apiKey: env:THREVA_ANTHROPIC_KEY", {
      env: { PATH: "/bin", THREVA_ANTHROPIC_KEY: "inherited-private-value" },
    });
    writeFileSync(r.pointer, "other: env:POINTER_KEY");
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls).toHaveLength(1);
    expect(r.securityCalls[0]?.[2]).toBe("ai.meta-factory.cortex.cortex.POINTER_KEY");
    expect(r.execCalls[0]?.env.THREVA_ANTHROPIC_KEY).toBe("inherited-private-value");
    expect(r.execCalls[0]?.env.POINTER_KEY).toBe("sk-secret");
    expect(r.execCalls[0]?.env.PATH).toBe("/bin");
    expect(r.lines.join("\n")).not.toContain("inherited-private-value");
  });

  test("hands the process to Cortex: nothing supervises it, so its own exit is Cortex's to log", async () => {
    const r = rig("claude: {}");
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.execCalls).toHaveLength(1);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatch(/threva launch: started$/);
  });

  test("a spawn error is recorded and exits non-zero", async () => {
    const r = rig("x: 1", { exec: () => { throw new Error("no bun"); } });
    expect(await launch(r.argv, r.deps)).toBe(1);
    expect(r.lines.at(-1)).toContain("could not be started");
  });

  test("runner failures are actionable without logging their secret-bearing errors", async () => {
    for (const runner of ["security", "validate", "exec"] as const) {
      const r = rig("apiKey: env:THREVA_ANTHROPIC_KEY", {
        [runner]: runner === "exec"
          ? () => { throw new Error("synthetic-private-value"); }
          : () => Promise.reject(new Error("synthetic-private-value")),
      });
      expect(await launch(r.argv, r.deps)).toBe(1);
      expect(r.lines.join("\n")).not.toContain("synthetic-private-value");
      expect(doctor(["--log", "/l"], { readLog: () => r.lines.join("\n") }).output).toContain("threva launch:");
    }
  });

  test("an unreadable config is recorded without reflecting the filesystem error", async () => {
    const r = rig("", { readConfig: () => { throw new Error("synthetic-private-value"); } });
    expect(await launch(r.argv, r.deps)).toBe(1);
    expect(r.execCalls).toHaveLength(0);
    expect(r.securityCalls).toHaveLength(0);
    expect(r.lines.join("\n")).toContain("Check its path and permissions");
    expect(r.lines.join("\n")).not.toContain("synthetic-private-value");
  });

  test("a missing Keychain item records one line and does not start Cortex", async () => {
    const r = rig("apiKey: env:THREVA_ANTHROPIC_KEY", {
      security: () => Promise.resolve({ status: 44, stdout: "synthetic-private-value" }),
    });
    expect(await launch(r.argv, r.deps)).toBe(1);
    expect(r.execCalls).toHaveLength(0);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toContain("THREVA_ANTHROPIC_KEY");
    expect(r.lines[0]).toContain("threva setup");
    expect(r.lines[0]).not.toContain("synthetic-private-value");
  });

  test("an invalid config records the error and migrate-config", async () => {
    const r = rig("x: 1", { validate: () => Promise.resolve({ ok: false, output: "mc.port\nmust be a number" }) });
    expect(await launch(r.argv, r.deps)).toBe(1);
    expect(r.execCalls).toHaveLength(0);
    expect(r.lines[0]).toContain("mc.port must be a number");
    expect(r.lines[0]).toContain("migrate-config");
  });

  test("a Claude Code stack reads no Keychain item", async () => {
    const r = rig("claude: {}\n");
    expect(await launch(r.argv, r.deps)).toBe(0);
    expect(r.securityCalls).toHaveLength(0);
    expect(r.execCalls).toHaveLength(1);
  });
});

describe("threva doctor", () => {
  test("prints the last recorded error", async () => {
    const r = rig("apiKey: env:THREVA_ANTHROPIC_KEY", { security: () => Promise.resolve({ status: 44, stdout: "" }) });
    await launch(r.argv, r.deps);
    const out = doctor(["--log", "/l"], { readLog: () => `${r.lines.join("\n")}\n` });
    expect(out.output).toBe(r.lines[0]);
  });

  test("says so when nothing is recorded or the last launch started", async () => {
    expect(doctor(["--log", "/l"], { readLog: () => null }).output).toBe("no error recorded");
    const r = rig("claude: {}");
    await launch(r.argv, r.deps);
    expect(doctor(["--log", "/l"], { readLog: () => `${r.lines.join("\n")}\n` }).output).toBe("no error recorded");
  });
});
