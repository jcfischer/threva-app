import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { ACT_RETRY_ID_MESSAGE, actRetryId } from "../eslint/act-retry-id";

const root = join(import.meta.dir, "..");
const fixture = join(root, "test/fixtures/act-retry-id.ts");

async function flaggedLines(): Promise<number[]> {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [{
      files: ["**/*.ts"],
      languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: root } },
      plugins: { threva: { rules: { "act-retry-id": actRetryId } } },
      rules: { "threva/act-retry-id": "error" },
    }],
  });
  const [result] = await eslint.lintFiles([fixture]);
  for (const message of result.messages) expect(message.message).toBe(ACT_RETRY_ID_MESSAGE);
  return result.messages.map((message) => message.line);
}

describe("threva/act-retry-id", () => {
  test("refuses every id an act's call did not get from the act: minted outside, minted inside (#166), or held in a ref", async () => {
    expect(await flaggedLines()).toEqual([9, 12, 14]);
  }, 30_000);
});
