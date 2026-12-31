import { trafficBindings } from "../../apps/issuer/src/traffic.js";
export const allowLimits = () =>
  Object.fromEntries(
    trafficBindings().map(({ name }) => [
      name,
      { limit: async () => ({ success: true }) },
    ]),
  );
