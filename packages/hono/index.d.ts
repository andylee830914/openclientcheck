import type { MiddlewareHandler } from "hono";
import type {
  Claims,
  RequestVerificationOptions,
} from "@openclientcheck/server";
export type OpenClientCheckVariables = { openclientcheck: Claims };
export function openClientCheck(
  options: RequestVerificationOptions,
): MiddlewareHandler<{ Variables: OpenClientCheckVariables }>;
