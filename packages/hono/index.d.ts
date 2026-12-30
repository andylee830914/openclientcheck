import type { MiddlewareHandler } from "hono";
import type { Claims, RequestVerificationOptions } from "@edgecheck/server";
export type EdgeCheckVariables = { edgecheck: Claims };
export function edgeCheck(
  options: RequestVerificationOptions,
): MiddlewareHandler<{ Variables: EdgeCheckVariables }>;
