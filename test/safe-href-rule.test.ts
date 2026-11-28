import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { SAFE_HREF_CAST_MESSAGE, SAFE_HREF_MESSAGE, safeHrefRule } from "../eslint/safe-href";

const root = join(import.meta.dir, "..");

async function flagged(): Promise<{ line: number; message: string }[]> {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [{
      files: ["**/*.tsx"],
      languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: root } },
      plugins: { threva: { rules: { "safe-href": safeHrefRule } } },
      rules: { "threva/safe-href": "error" },
    }],
  });
  const [result] = await eslint.lintFiles([join(root, "test/fixtures/safe-href.tsx")]);
  return result.messages.map(({ line, message }) => ({ line, message }));
}

describe("threva/safe-href", () => {
  test("refuses an unchecked URL at every navigation sink (href, formAction, action, a frame's src, open on window, globalThis, self, location.assign and replace, location and .href assignments) and any cast that makes a SafeHref; allows checked, constant and literal targets, an image's src and as const", async () => {
    const messages = await flagged();
    expect(messages).toEqual([
      { line: 7, message: SAFE_HREF_MESSAGE },
      { line: 8, message: SAFE_HREF_MESSAGE },
      { line: 9, message: SAFE_HREF_CAST_MESSAGE },
      { line: 16, message: SAFE_HREF_CAST_MESSAGE },
      { line: 17, message: SAFE_HREF_CAST_MESSAGE },
      { line: 18, message: SAFE_HREF_MESSAGE },
      { line: 19, message: SAFE_HREF_MESSAGE },
      { line: 20, message: SAFE_HREF_MESSAGE },
      { line: 21, message: SAFE_HREF_MESSAGE },
      { line: 22, message: SAFE_HREF_MESSAGE },
      { line: 25, message: SAFE_HREF_MESSAGE },
      { line: 26, message: SAFE_HREF_MESSAGE },
      { line: 27, message: SAFE_HREF_MESSAGE },
      { line: 28, message: SAFE_HREF_MESSAGE },
    ]);
  }, 30_000);
});
