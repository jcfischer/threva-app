import type { Rule } from "eslint";
import type { ArrowFunctionExpression, CallExpression, Expression, FunctionExpression, Node, SpreadElement, Super } from "estree";
import type * as ts from "typescript";

export const ACT_RETRY_ID_MESSAGE =
 "A retried act must resend its first request id. Pass the requestId that act(identity, (requestId) => ...) hands to the call, not an id minted or held outside it.";

type Fn = ArrowFunctionExpression | FunctionExpression;
interface TypedServices { program?: ts.Program; esTreeNodeToTSNodeMap?: { get(node: Node): ts.Node } }

const isAct = (callee: Expression | Super): boolean =>
 (callee.type === "Identifier" && callee.name === "act") ||
 (callee.type === "MemberExpression" && callee.property.type === "Identifier" && callee.property.name === "act");

const asThunk = (arg: Expression | SpreadElement | undefined): Fn | null =>
 arg && (arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression") ? arg : null;

const isRequestId = (type: ts.Type): boolean =>
 type.aliasSymbol?.name === "RequestId" || type.getProperties().some((p) => p.getName().includes("requestIdBrand"));

const isOwnId = (fn: Fn, arg: Node): boolean => {
 const first = fn.params.at(0);
 return first?.type === "Identifier" && arg.type === "Identifier" && arg.name === first.name;
};

export const actRetryId: Rule.RuleModule = {
 meta: { type: "problem", docs: { description: "A retried act resends the id it was handed" }, messages: { foreign: ACT_RETRY_ID_MESSAGE }, schema: [] },
 create(context) {
  const { program, esTreeNodeToTSNodeMap: nodes } = context.sourceCode.parserServices as TypedServices;
  if (!program || !nodes) throw new Error("threva/act-retry-id needs type information: run it with parserOptions.projectService.");
  const checker = program.getTypeChecker();
  const thunks: Fn[] = [];
  const opened = new Set<CallExpression>();
  return {
   CallExpression(call: CallExpression) {
    const thunk = isAct(call.callee) ? asThunk(call.arguments[1]) : null;
    if (thunk) { thunks.push(thunk); opened.add(call); return; }
    const fn = thunks.at(-1);
    if (!fn) return;
    for (const arg of call.arguments) {
     if (arg.type === "SpreadElement" || isOwnId(fn, arg)) continue;
     if (isRequestId(checker.getTypeAtLocation(nodes.get(arg)))) context.report({ node: arg, messageId: "foreign" });
    }
   },
   "CallExpression:exit"(call: CallExpression) {
    if (opened.delete(call)) thunks.pop();
   },
  };
 },
};
