import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { REQUEST_ID_CAST_MESSAGE, requestIdSyntax } from "../eslint/request-ids";

const linter = new Linter({ configType: "flat" });
const config: Linter.Config[] = [
 { files: ["**/*.tsx"], languageOptions: { parser: tseslint.parser }, rules: { "no-restricted-syntax": requestIdSyntax } },
];
const messages = (code: string) => linter.verify(code, config, "x.tsx").map((m) => m.message);

describe("request id cast lint", () => {
 test("refuses a hand-made RequestId", () => {
  expect(messages('const id = "abc" as RequestId;')).toEqual([REQUEST_ID_CAST_MESSAGE]);
 });

 test("allows an id from newRequestId()", () => {
  expect(messages("const id = newRequestId();")).toEqual([]);
 });
});
