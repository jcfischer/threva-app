import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { ACT_INLINE_MESSAGE, ACT_RETRY_ID_MESSAGE, actRetryId } from "../eslint/act-retry-id";

const root = join(import.meta.dir, "..");
const fixture = join(root, "test/fixtures/act-retry-id.ts");

async function flagged(): Promise<{ line: number; message: string }[]> {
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
  return result.messages.map(({ line, message }) => ({ line, message }));
}

describe("threva/act-retry-id", () => {
  test("refuses every id an act's call did not get from the act: minted outside, minted inside (#166), held in a ref, or nested in an object; and a named function it cannot check", async () => {
    expect(await flagged()).toEqual([
      { line: 9, message: ACT_RETRY_ID_MESSAGE },
      { line: 12, message: ACT_RETRY_ID_MESSAGE },
      { line: 14, message: ACT_RETRY_ID_MESSAGE },
      { line: 24, message: ACT_RETRY_ID_MESSAGE },
      { line: 27, message: ACT_INLINE_MESSAGE },
    ]);
  }, 30_000);
});
