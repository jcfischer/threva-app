import type { Linter } from "eslint";

export const REQUEST_ID_CAST_MESSAGE =
 "Mint a RequestId with newRequestId() from @desk/client. A cast lets a hand-made or wrong-format id reach Cortex; the client writes each route's format.";

export const requestIdSyntax: Linter.RuleEntry = [
 "error",
 { selector: "TSAsExpression[typeAnnotation.typeName.name='RequestId']", message: REQUEST_ID_CAST_MESSAGE },
];
