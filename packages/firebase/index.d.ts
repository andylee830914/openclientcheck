import { CustomProvider, type AppCheckTokenResult } from "firebase/app-check";
import type { ExchangeOptions } from "@edgecheck/web";
export class EdgeCheckProvider extends CustomProvider {
  constructor(options: ExchangeOptions);
  getLimitedUseToken(action: string): Promise<AppCheckTokenResult>;
}
export function getEdgeCheckLimitedUseToken(
  provider: EdgeCheckProvider,
  action: string,
): Promise<AppCheckTokenResult>;
