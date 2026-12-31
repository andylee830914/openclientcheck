import { CustomProvider } from "firebase/app-check";
import { createProofExchange } from "@openclientcheck/web";

/**
 * Use Firebase's own App Check token cache, refresh and listeners for a
 * dedicated Firebase app instance whose protected APIs verify OpenClientCheck JWTs.
 * These JWTs are not Firebase-issued App Check tokens.
 */
export class OpenClientCheckProvider extends CustomProvider {
  #exchange;
  constructor(options) {
    const exchange = createProofExchange(options);
    super({
      getToken: async () => {
        const { token, expireTimeMillis } = await exchange.getToken();
        return { token, expireTimeMillis };
      },
    });
    this.#exchange = exchange;
  }
  /** Cancel any pending verification UI. Disable Firebase auto-refresh separately. */
  stop() {
    this.#exchange.stop();
  }
  // Firebase's getLimitedUseToken does not carry an OpenClientCheck action.
  // Never substitute a reusable JWT for an action-bound limited-use proof.
  async getLimitedUseToken(action) {
    const { token } = await this.#exchange.getLimitedUseToken(action);
    return { token };
  }
}
export const getOpenClientCheckLimitedUseToken = (provider, action) =>
  provider.getLimitedUseToken(action);
