import type { Rule } from "eslint";
import type { CallExpression, Node } from "estree";
import type * as ts from "typescript";

export const SAFE_HREF_MESSAGE =
 "A link target must be a SafeHref. Pass the URL through safeHref() from @desk/safe-link, which drops javascript:, data: and every other scheme but http, https and message.";

export const SAFE_HREF_CAST_MESSAGE =
 "Only src/ui/api/safe-link.ts makes a SafeHref. Use safeHref() for a URL from Cortex or the user, constantHref() for a literal https URL, or underHref() to append path segments.";

interface TypedServices { program?: ts.Program; esTreeNodeToTSNodeMap?: { get(node: Node): ts.Node } }
interface JsxAttribute { type: "JSXAttribute"; name: { type: string; name?: string }; value: { type: string; expression?: Node } | null }
interface AsExpression { type: "TSAsExpression"; typeAnnotation: { type: string; typeName?: { type: string; name?: string } } }

const isSafeHref = (type: ts.Type): boolean =>
 type.aliasSymbol?.name === "SafeHref" || type.getProperties().some((p) => p.getName().includes("safeHrefBrand"));

export const safeHrefRule: Rule.RuleModule = {
 meta: { type: "problem", docs: { description: "Every link target passed safeHref" }, messages: { unsafe: SAFE_HREF_MESSAGE, cast: SAFE_HREF_CAST_MESSAGE }, schema: [] },
 create(context) {
  const { program, esTreeNodeToTSNodeMap: nodes } = context.sourceCode.parserServices as TypedServices;
  if (!program || !nodes) throw new Error("threva/safe-href needs type information: run it with parserOptions.projectService.");
  const checker = program.getTypeChecker();
  const safe = (node: Node): boolean => {
   const type = checker.getTypeAtLocation(nodes.get(node));
   return type.isUnion() ? type.types.every((part) => isSafeHref(part) || (part.flags & 32768) !== 0 || (part.flags & 65536) !== 0) : isSafeHref(type);
  };
  return {
   JSXAttribute(raw: unknown) {
    const attribute = raw as JsxAttribute;
    if (attribute.name.name !== "href" || attribute.value?.type !== "JSXExpressionContainer" || !attribute.value.expression) return;
    const { expression } = attribute.value;
    if (!safe(expression)) context.report({ node: expression, messageId: "unsafe" });
   },
   CallExpression(call: CallExpression) {
    const callee = call.callee;
    const opens = callee.type === "MemberExpression" && callee.object.type === "Identifier" && callee.object.name === "window" && callee.property.type === "Identifier" && callee.property.name === "open";
    const url = call.arguments.at(0);
    if (opens && url && url.type !== "SpreadElement" && !safe(url)) context.report({ node: url, messageId: "unsafe" });
   },
   TSAsExpression(raw: unknown) {
    const cast = raw as AsExpression;
    if (cast.typeAnnotation.typeName?.name === "SafeHref") context.report({ node: raw as Node, messageId: "cast" });
   },
  };
 },
};
