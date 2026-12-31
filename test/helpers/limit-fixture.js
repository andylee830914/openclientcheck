import { trafficBindings } from "../../traffic.js";
export const allowLimits = () =>
  Object.fromEntries(
    trafficBindings().map(({ name }) => [
      name,
      { limit: async () => ({ success: true }) },
    ]),
  );
