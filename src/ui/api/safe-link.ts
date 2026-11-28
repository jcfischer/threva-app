const ALLOWED = new Set(["http:", "https:", "message:"]);

declare const safeHrefBrand: unique symbol;

export type SafeHref = string & { readonly [safeHrefBrand]: true };

export function safeHref(url: string | undefined | null): SafeHref | undefined {
  if (!url) return undefined;
  try {
    return ALLOWED.has(new URL(url).protocol) ? (url as SafeHref) : undefined;
  } catch {
    return undefined;
  }
}

export const constantHref = (url: `https://${string}`): SafeHref => url as SafeHref;

export const underHref = (base: SafeHref, ...segments: string[]): SafeHref => [base, ...segments.map(encodeURIComponent)].join("/") as SafeHref;
