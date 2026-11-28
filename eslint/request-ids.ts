import type { Linter } from "eslint";

export const RETRY_ID_MESSAGE =
 "A retried act must resend its first request id. Pass the requestId that act(identity, (requestId) => ...) hands to the call instead of minting one with newRequestId().";

export const REQUEST_ID_CAST_MESSAGE =
 "Mint a RequestId with newRequestId() from @desk/client. A cast lets a hand-made or wrong-format id reach Cortex; the client writes each route's format.";

const mintedInside = (callee: string) => `CallExpression[${callee}] > :function CallExpression[callee.name='newRequestId']`;

export const requestIdSyntax: Linter.RuleEntry = [
 "error",
 { selector: mintedInside("callee.name='act'"), message: RETRY_ID_MESSAGE },
 { selector: mintedInside("callee.property.name='act'"), message: RETRY_ID_MESSAGE },
 { selector: "TSAsExpression[typeAnnotation.typeName.name='RequestId']", message: REQUEST_ID_CAST_MESSAGE },
];
