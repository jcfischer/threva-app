declare const requestIdBrand: unique symbol;

export type RequestId = string & { readonly [requestIdBrand]: true };

export const newRequestId = (): RequestId => crypto.randomUUID() as RequestId;
