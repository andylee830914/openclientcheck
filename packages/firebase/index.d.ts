import { CustomProvider, type AppCheckTokenResult } from "firebase/app-check";
import type { ExchangeOptions } from "@openclientcheck/web";
export class OpenClientCheckProvider extends CustomProvider {
  constructor(options: ExchangeOptions);
  stop(): void;
  getLimitedUseToken(action: string): Promise<AppCheckTokenResult>;
}
export function getOpenClientCheckLimitedUseToken(
  provider: OpenClientCheckProvider,
  action: string,
): Promise<AppCheckTokenResult>;
