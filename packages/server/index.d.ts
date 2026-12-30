import type { JWTVerifyGetKey, JWTPayload, JWK } from "jose";
export type VerificationKey = JWTVerifyGetKey | CryptoKey | Uint8Array | JWK;
export interface ReplayDatabase {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<{ meta: { changes: number } }>;
    };
  };
}
export interface LimitedPolicy {
  db: ReplayDatabase;
  action: string;
}
export interface VerificationOptions {
  provider?: "turnstile" | "custom";
  debugOnly?: boolean;
  limited?: LimitedPolicy;
}
export interface Claims extends JWTPayload {
  origin: string;
  provider?: "turnstile" | "custom" | "debug";
  action?: string;
}
export interface RequestVerificationOptions extends VerificationOptions {
  issuer: string;
  appId: string;
  origins: string[];
  keys?: VerificationKey;
  /** Trusted credential header; defaults to X-App-Check. */
  headerName?: string;
}
export function verifier(
  issuer: string,
  appId: string,
  keys?: VerificationKey,
  options?: VerificationOptions,
): (
  token: string,
  context?: { origin: string | null; allowed: string[] },
) => Promise<Claims>;
export function createRequestVerifier(
  options: RequestVerificationOptions,
): (request: Request) => Promise<Claims>;
export interface Decision {
  allow: boolean;
  claims: Claims | null;
  result: string;
}
export function appGuard(
  env: Record<string, unknown>,
  options: {
    issuer: string;
    appId: string;
    provider?: "turnstile" | "custom";
    action?: string;
    route?: number;
    keys?: VerificationKey;
    headerName?: string;
  },
): (request: Request) => Promise<Decision>;
export function apiCheck(
  verify: (token: string) => Promise<Claims>,
  env: Record<string, unknown>,
  options?: {
    mode?: "enforce" | "monitor";
    route?: number;
    origins?: string[];
    headerName?: string;
  },
): (request: Request) => Promise<Decision>;
export function record(
  env: Record<string, unknown>,
  stage: "issuer" | "api",
  result: string,
  mode?: "enforce" | "monitor",
  route?: number,
  site?: number,
): void;
export function withSettings<T extends Record<string, unknown>>(
  env: T,
): Promise<T>;
