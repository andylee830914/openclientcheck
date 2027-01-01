export interface ExchangeOptions {
  issuer?: string;
  appId: string;
  siteKey?: string;
  container?: HTMLElement | string;
  /** Defaults to interaction-only; always/execute require an explicit container. */
  appearance?: "interaction-only" | "always" | "execute";
  challenge?: () => Promise<string>;
  provider?: "turnstile" | "custom";
  debugToken?: string;
}
export interface ClientCheckOptions extends ExchangeOptions {
  /** true prefetches and refreshes; false stays on-demand. Omit to inherit the issuer's renewal policy after first use. */
  isTokenAutoRefreshEnabled?: boolean;
}
export interface ProofToken {
  token: string;
  expireTimeMillis: number;
  autoRefresh: boolean;
}
export interface ProofExchange {
  getToken(): Promise<ProofToken>;
  getLimitedUseToken(action: string): Promise<ProofToken>;
  stop(): void;
}
export interface ClientCheckClient {
  getToken(force?: boolean): Promise<string>;
  getLimitedUseToken(action: string): Promise<string>;
  stop(): void;
}
export function createProofExchange(options: ExchangeOptions): ProofExchange;
export function createClientCheck(
  options: ClientCheckOptions,
): ClientCheckClient;
/** @deprecated Use ClientCheckOptions instead. */
export type AppCheckOptions = ClientCheckOptions;
/** @deprecated Use ClientCheckClient instead. */
export type AppCheckClient = ClientCheckClient;
/** @deprecated Use createClientCheck instead. */
export const createAppCheck: typeof createClientCheck;
export function getLimitedUseToken(
  client: ClientCheckClient,
  action: string,
): Promise<string>;

export class ClientCheckRetryError extends Error {
  constructor(status: number, retryAfterMs: number);
  readonly status: number;
  readonly retryAfterMs: number;
}
