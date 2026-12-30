import { CustomProvider } from "firebase/app-check";
import { createProofExchange } from "@edgecheck/web";

/**
 * Use Firebase's own App Check token cache, refresh and listeners for a
 * dedicated Firebase app instance whose protected APIs verify EdgeCheck JWTs.
 * These JWTs are not Firebase-issued App Check tokens.
 */
export class EdgeCheckProvider extends CustomProvider {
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
  // Firebase's getLimitedUseToken does not carry an EdgeCheck action.
  // Never substitute a reusable JWT for an action-bound limited-use proof.
  async getLimitedUseToken(action) {
    const { token } = await this.#exchange.getLimitedUseToken(action);
    return { token };
  }
}
export const getEdgeCheckLimitedUseToken = (provider, action) =>
  provider.getLimitedUseToken(action);
