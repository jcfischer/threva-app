import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { REQUEST_ID_CAST_MESSAGE, RETRY_ID_MESSAGE, requestIdSyntax } from "../eslint/request-ids";

const linter = new Linter({ configType: "flat" });
const config: Linter.Config[] = [
 { files: ["**/*.tsx"], languageOptions: { parser: tseslint.parser }, rules: { "no-restricted-syntax": requestIdSyntax } },
];
const messages = (code: string) => linter.verify(code, config, "x.tsx").map((m) => m.message);

describe("request id lint", () => {
 test("refuses an id minted inside the call an act retries, the shape that defeated the retry rule in #166", () => {
  expect(messages("act({ ruling: key }, () => client.queue.ruling(key, text, newRequestId()));")).toEqual([RETRY_ID_MESSAGE]);
  expect(messages("card.act({ invite: key }, async () => client.mail.inviteReply(key, reply, newRequestId()));")).toEqual([RETRY_ID_MESSAGE]);
 });

 test("allows the id the act hands over", () => {
  expect(messages("act({ ruling: key }, (requestId) => client.queue.ruling(key, text, requestId));")).toEqual([]);
 });

 test("allows a fresh id for a write that no act retries", () => {
  expect(messages("void client.myDay.change(date, command, newRequestId());")).toEqual([]);
 });

 test("refuses a hand-made RequestId", () => {
  expect(messages('const id = "abc" as RequestId;')).toEqual([REQUEST_ID_CAST_MESSAGE]);
 });
});
