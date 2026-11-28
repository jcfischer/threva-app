import type { Rule } from "eslint";
import type { AssignmentExpression, CallExpression, Expression, Node, Super } from "estree";
import type * as ts from "typescript";

export const SAFE_HREF_MESSAGE =
 "A link target must be a SafeHref. Pass the URL through safeHref() from @desk/safe-link, which drops javascript:, data: and every other scheme but http, https and message.";

export const SAFE_HREF_CAST_MESSAGE =
 "Only src/ui/api/safe-link.ts makes a SafeHref. Use safeHref() for a URL from Cortex or the user, constantHref() for a literal https URL, or underHref() to append path segments.";

interface TypedServices { program?: ts.Program; esTreeNodeToTSNodeMap?: { get(node: Node): ts.Node } }
interface JsxName { type: string; name?: string | { name?: string } }
interface JsxAttribute { type: "JSXAttribute"; name: JsxName; value: { type: string; expression?: Node } | null; parent?: { name?: JsxName } }

const TYPE_FLAG_UNDEFINED = 32768;
const TYPE_FLAG_NULL = 65536;
const NAVIGATING_ATTRIBUTES = new Set(["href", "formAction", "action"]);
const FRAMES = new Set(["iframe", "frame", "embed", "object"]);
const WINDOWS = new Set(["window", "globalThis", "self"]);

const nameOf = (name: JsxName | undefined): string | undefined => (typeof name?.name === "string" ? name.name : undefined);

const isSafeHref = (type: ts.Type): boolean =>
 type.aliasSymbol?.name === "SafeHref" || type.getProperties().some((p) => p.getName().includes("safeHrefBrand"));

const isNamed = (node: Expression | Super, names: Set<string>): boolean => node.type === "Identifier" && names.has(node.name);

const isLocation = (node: Expression | Super): boolean =>
 (node.type === "Identifier" && node.name === "location") ||
 (node.type === "MemberExpression" && node.property.type === "Identifier" && node.property.name === "location");

export const safeHrefRule: Rule.RuleModule = {
 meta: { type: "problem", docs: { description: "Every navigation target passed safeHref" }, messages: { unsafe: SAFE_HREF_MESSAGE, cast: SAFE_HREF_CAST_MESSAGE }, schema: [] },
 create(context) {
  const { program, esTreeNodeToTSNodeMap: nodes } = context.sourceCode.parserServices as TypedServices;
  if (!program || !nodes) throw new Error("threva/safe-href needs type information: run it with parserOptions.projectService.");
  const checker = program.getTypeChecker();
  const typeOf = (node: Node) => checker.getTypeAtLocation(nodes.get(node));
  const nullish = (type: ts.Type) => (type.flags & (TYPE_FLAG_UNDEFINED | TYPE_FLAG_NULL)) !== 0;
  const safe = (node: Node): boolean => {
   const type = typeOf(node);
   return type.isUnion() ? type.types.every((part) => isSafeHref(part) || nullish(part)) : isSafeHref(type);
  };
  const carriesSafeHref = (type: ts.Type): boolean =>
   isSafeHref(type) ||
   (type.isUnionOrIntersection() && type.types.some(carriesSafeHref)) ||
   checker.getPropertiesOfType(type).some((p) => !p.getName().includes("safeHrefBrand") && isSafeHref(checker.getTypeOfSymbol(p)));
  const target = (node: Node | undefined) => { if (node && !safe(node)) context.report({ node, messageId: "unsafe" }); };
  const cast = (raw: unknown) => { if (carriesSafeHref(typeOf(raw as Node))) context.report({ node: raw as Node, messageId: "cast" }); };
  return {
   JSXAttribute(raw: unknown) {
    const attribute = raw as JsxAttribute;
    const name = nameOf(attribute.name);
    const element = nameOf(attribute.parent?.name);
    const navigates = name !== undefined && (NAVIGATING_ATTRIBUTES.has(name) || (name === "src" && element !== undefined && FRAMES.has(element)));
    if (navigates && attribute.value?.type === "JSXExpressionContainer") target(attribute.value.expression);
   },
   CallExpression(call: CallExpression) {
    const { callee } = call;
    const url = call.arguments.at(0);
    if (!url || url.type === "SpreadElement") return;
    const opens = (callee.type === "Identifier" && callee.name === "open") ||
     (callee.type === "MemberExpression" && callee.property.type === "Identifier" && callee.property.name === "open" && isNamed(callee.object, WINDOWS));
    const assigns = callee.type === "MemberExpression" && callee.property.type === "Identifier" && (callee.property.name === "assign" || callee.property.name === "replace") && isLocation(callee.object);
    if (opens || assigns) target(url);
   },
   AssignmentExpression(assignment: AssignmentExpression) {
    const { left } = assignment;
    const toHref = left.type === "MemberExpression" && left.property.type === "Identifier" && left.property.name === "href";
    if (toHref || (left.type !== "MemberExpression" && left.type === "Identifier" && left.name === "location") || (left.type === "MemberExpression" && isLocation(left))) target(assignment.right);
   },
   TSAsExpression: cast,
   TSTypeAssertion: cast,
  };
 },
};
