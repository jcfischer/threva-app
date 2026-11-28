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
const LOCATION = new Set(["location"]);
const OPEN = new Set(["open"]);
const NAVIGATE = new Set(["assign", "replace"]);
const HREF = new Set(["href"]);

const nameOf = (name: JsxName | undefined): string | undefined => (typeof name?.name === "string" ? name.name : undefined);

const isSafeHref = (type: ts.Type): boolean =>
 type.aliasSymbol?.name === "SafeHref" || type.getProperties().some((p) => p.getName().includes("safeHrefBrand"));

const isNamed = (node: Expression | Super, names: Set<string>): boolean => node.type === "Identifier" && names.has(node.name);

const member = (node: Expression | Super | Node, names: Set<string>): node is Expression & { type: "MemberExpression" } =>
 node.type === "MemberExpression" && node.property.type === "Identifier" && names.has(node.property.name);

const isLocation = (node: Expression | Super | Node): boolean => (node.type === "Identifier" && node.name === "location") || member(node, LOCATION);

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
  const cast = (raw: unknown) => {
   const assertion = raw as { typeAnnotation: { type: string; typeName?: { type: string; name?: string } } };
   const asConst = assertion.typeAnnotation.type === "TSTypeReference" && assertion.typeAnnotation.typeName?.name === "const";
   if (!asConst && carriesSafeHref(typeOf(raw as Node))) context.report({ node: raw as Node, messageId: "cast" });
  };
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
    const opens = (callee.type === "Identifier" && callee.name === "open") || (member(callee, OPEN) && isNamed(callee.object, WINDOWS));
    const assigns = member(callee, NAVIGATE) && isLocation(callee.object);
    if (opens || assigns) target(url);
   },
   AssignmentExpression(assignment: AssignmentExpression) {
    const { left } = assignment;
    if (member(left, HREF) || isLocation(left)) target(assignment.right);
   },
   TSAsExpression: cast,
   TSTypeAssertion: cast,
  };
 },
};
