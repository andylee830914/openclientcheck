export interface ExchangeOptions {
  issuer?: string;
  appId: string;
  siteKey?: string;
  container?: HTMLElement | string;
  challenge?: () => Promise<string>;
  provider?: "turnstile" | "custom";
  debugToken?: string;
}
export interface AppCheckOptions extends ExchangeOptions {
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
}
export interface AppCheckClient {
  getToken(force?: boolean): Promise<string>;
  getLimitedUseToken(action: string): Promise<string>;
  stop(): void;
}
export function createProofExchange(options: ExchangeOptions): ProofExchange;
export function createAppCheck(options: AppCheckOptions): AppCheckClient;
export function getLimitedUseToken(
  client: AppCheckClient,
  action: string,
): Promise<string>;
