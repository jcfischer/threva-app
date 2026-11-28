import type { AST, Rule } from "eslint";

const TS_SUPPRESSION = /^\s*@ts-(ignore|expect-error|nocheck)\b/;
const LICENSE = /licen[cs]e|copyright|SPDX-License-Identifier/i;
const URL = /https?:\/\//;

type Comment = AST.Program["comments"][number];

function isAllowed(comment: Comment, first: boolean): boolean {
 const { type, value } = comment;
 if (first && LICENSE.test(value)) return true;
 if (type === "Line" && /^\/\s*<reference\b/.test(value)) return true;
 if (/^\s*prettier-ignore\b/.test(value)) return true;
 if (URL.test(value)) return true;
 return false;
}

export const noComments: Rule.RuleModule = {
 meta: {
  type: "suggestion",
  docs: { description: "Say it in code, not in a comment" },
  messages: {
   suppression:
    "Type-check suppression. Fix the type error instead. A test that needs a wrong-typed value casts through `unknown`.",
   comment:
    "Comment. Say it in code: rename, extract, add a type or a test. Kept: a URL to the issue or vendor doc behind a constraint, a license header. A /** doc */ is a comment too: let the name and the type say it.",
  },
  schema: [],
 },
 create(context) {
  const source = context.sourceCode;
  return {
   Program() {
    const comments = source.getAllComments().filter((c) => (c.type as string) !== "Shebang");
    comments.forEach((comment, i) => {
     if (!comment.loc) return;
     if (TS_SUPPRESSION.test(comment.value)) context.report({ loc: comment.loc, messageId: "suppression" });
     else if (!isAllowed(comment, i === 0)) context.report({ loc: comment.loc, messageId: "comment" });
    });
   },
  };
 },
};

export const threva = { rules: { "no-comments": noComments } };
