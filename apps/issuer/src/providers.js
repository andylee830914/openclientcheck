import { checkDebug } from "./registry.js";

const turnstile = {
  ready(e) {
    return !!(
      e.SITE_KEY &&
      e.TURNSTILE_SECRET &&
      (e.ISSUER === "http://localhost:8787" ||
        (!/^[123]x000000/.test(e.TURNSTILE_SECRET) &&
          e.TURNSTILE_SECRET !== "REPLACE"))
    );
  },
  async verify(e, { response, origin }) {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        // Reject non-2xx responses without following redirects on older Workers.
        redirect: "manual",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: e.TURNSTILE_SECRET, response }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return "provider";
    const result = await res.json();
    if (result.success !== true) return "challenge";
    const dummy =
      e.ISSUER === "http://localhost:8787" &&
      e.TURNSTILE_SECRET === "1x0000000000000000000000000000000AA";
    if (!dummy && result.hostname !== new URL(origin).hostname)
      return "hostname";
    if (!dummy && result.action !== "openclientcheck") return "action";
    return true;
  },
};
const custom = {
  ready: (e) => typeof e.CUSTOM_PROVIDER?.fetch === "function",
  async verify(e, { response, origin }) {
    const res = await e.CUSTOM_PROVIDER.fetch(
      "https://provider.internal/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Reject non-2xx responses without following redirects on older Workers.
        redirect: "manual",
        body: JSON.stringify({ appId: e.APP_ID, origin, proof: response }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return "provider";
    const v = await res.json();
    return v?.success === true && v.appId === e.APP_ID && v.origin === origin
      ? true
      : "challenge";
  },
};
const debug = {
  ready: (e) => !!e.DB && e.DEBUG === true,
  async verify(e, { debugToken }) {
    return (await checkDebug(e, debugToken)) ? true : "challenge";
  },
};
export const providers = new Map([
  ["turnstile", turnstile],
  ["custom", custom],
  ["debug", debug],
]);
