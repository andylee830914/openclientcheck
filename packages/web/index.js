// The Worker and both browser SDKs share exactly one exchange implementation.
const actionPattern = /^[-a-zA-Z0-9_.:]{1,64}$/;
let turnstileLoading;

function loadTurnstile() {
  if (globalThis.window?.turnstile) return Promise.resolve(window.turnstile);
  if (!globalThis.document)
    return Promise.reject(Error("Turnstile requires a browser"));
  if (!turnstileLoading) {
    turnstileLoading = new Promise((resolve, reject) => {
      const source =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      const existing = Array.from(document.scripts).find(
        (script) => script.src === source,
      );
      const script = existing || document.createElement("script");
      let timer;
      const cleanup = () => {
        clearTimeout(timer);
        script.removeEventListener("load", loaded);
        script.removeEventListener("error", failed);
      };
      function failed() {
        cleanup();
        if (!existing) script.remove();
        reject(Error("Turnstile unavailable"));
      }
      function loaded() {
        if (!window.turnstile) return failed();
        cleanup();
        resolve(window.turnstile);
      }
      script.addEventListener("load", loaded, { once: true });
      script.addEventListener("error", failed, { once: true });
      timer = setTimeout(failed, 15000);
      if (!existing) {
        script.src = source;
        script.async = true;
        document.head.append(script);
      } else if (window.turnstile) loaded();
    }).catch((error) => {
      turnstileLoading = undefined;
      throw error;
    });
  }
  return turnstileLoading;
}

async function renderChallenge(siteKey, container) {
  const turnstile = await loadTurnstile();
  let owned;
  const target = container ?? (owned = document.createElement("div"));
  if (owned) {
    if (!document.body)
      await new Promise((resolve) =>
        document.addEventListener("DOMContentLoaded", resolve, { once: true }),
      );
    document.body.append(owned);
  }
  return new Promise((resolve, reject) => {
    let id;
    let finished = false;
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      if (id !== undefined) {
        try {
          turnstile.remove(id);
        } catch {}
      }
      owned?.remove();
    };
    const finish = (value) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (value) resolve(value);
      else reject(Error("Challenge failed or timed out"));
    };
    timer = setTimeout(() => finish(), 120000);
    try {
      id = turnstile.render(target, {
        sitekey: siteKey,
        action: "openclientcheck",
        callback: finish,
        "error-callback": () => finish(),
        "expired-callback": () => finish(),
        "timeout-callback": () => finish(),
      });
      if (finished) cleanup();
    } catch {
      finish();
    }
  });
}

function issuerOrigin(value) {
  const url = new URL(value);
  if (
    url.origin !== value ||
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      ))
  ) {
    throw Error(
      "Issuer must be an exact HTTPS origin (HTTP localhost is allowed)",
    );
  }
  return url.origin;
}

/** A retryable exchange failure. The SDK does not re-use a spent proof. */
export class ClientCheckRetryError extends Error {
  constructor(status, retryAfterMs) {
    super(
      status === 429
        ? "Exchange rate limited"
        : "Exchange temporarily unavailable",
    );
    this.name = "ClientCheckRetryError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}
function retryDelay(response, fallback) {
  const value = response?.headers.get("Retry-After");
  if (!value) return fallback;
  const seconds = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(seconds) && seconds >= 0
    ? Math.max(fallback, seconds)
    : fallback;
}

/** Uncached token exchange; callers own the token lifecycle. */
export function createProofExchange({
  issuer = globalThis.location?.origin,
  appId,
  siteKey,
  container,
  challenge,
  provider,
  debugToken,
}) {
  const origin = issuerOrigin(issuer);
  if (typeof appId !== "string" || !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(appId))
    throw Error("Invalid app ID");
  if (provider !== undefined && !["turnstile", "custom"].includes(provider))
    throw Error("Unknown provider");
  if (provider === "custom" && !debugToken && typeof challenge !== "function")
    throw Error("Configure a custom challenge");
  let config,
    reloadConfig = false;
  let blockedUntil = 0,
    blockedStatus = 503,
    failures = 0;
  function ready() {
    if (Date.now() < blockedUntil)
      throw new ClientCheckRetryError(blockedStatus, blockedUntil - Date.now());
  }
  function block(status, response) {
    const fallback =
      status === 429
        ? 60000
        : Math.min(60000, 5000 * 2 ** Math.min(failures++, 4));
    const delay = retryDelay(response, fallback);
    blockedUntil = Math.max(
      blockedUntil,
      Date.now() + delay + Math.random() * Math.min(15000, delay * 0.25),
    );
    blockedStatus = status;
    return new ClientCheckRetryError(
      status,
      Math.ceil(blockedUntil - Date.now()),
    );
  }
  async function fetchProof(url, init) {
    ready();
    let response;
    try {
      response = await fetch(url, init);
    } catch {
      throw block(503);
    }
    if (response.status === 429 || response.status >= 500)
      throw block(response.status, response);
    return response;
  }
  let widgetQueue = Promise.resolve();

  async function settings() {
    if (siteKey || challenge || debugToken || provider === "custom")
      return { siteKey, provider: provider ?? "turnstile" };
    if (!config) {
      config = (async () => {
        const res = await fetchProof(
          origin + "/config?appId=" + encodeURIComponent(appId),
          {
            cache: reloadConfig ? "reload" : "default",
            credentials: "omit",
            redirect: "error",
            signal: AbortSignal.timeout(12000),
          },
        );
        if (!res.ok) throw Error("Configuration unavailable");
        const data = await res.json();
        if (
          data.appId !== appId ||
          data.provider !== "turnstile" ||
          (provider && provider !== data.provider) ||
          typeof data.siteKey !== "string" ||
          !data.siteKey
        )
          throw Error("Configure the app provider and challenge");
        reloadConfig = false;
        return { siteKey: data.siteKey, provider: data.provider };
      })().catch((error) => {
        config = undefined;
        throw error;
      });
    }
    return config;
  }

  async function exchange(action) {
    if (
      action !== undefined &&
      (debugToken || typeof action !== "string" || !actionPattern.test(action))
    )
      throw Error("Invalid limited-use action");
    ready();
    const cfg = await settings();
    let response;
    if (debugToken) response = "debug";
    else if (challenge) response = await challenge();
    else {
      // Each invocation gets a fresh widget proof, without competing renders
      // when concurrent regular and limited-use requests share a container.
      const next = widgetQueue.then(() => {
        ready();
        return renderChallenge(cfg.siteKey, container);
      });
      widgetQueue = next.catch(() => {});
      response = await next;
    }
    if (typeof response !== "string" || !response)
      throw Error("Challenge returned no proof");
    const start = Date.now();
    const res = await fetchProof(
      origin + "/exchange?appId=" + encodeURIComponent(appId),
      {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId,
          response,
          debugToken,
          provider: cfg.provider,
          action,
        }),
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!res.ok) {
      // A changed widget may require fresh public configuration on the next attempt.
      if (res.status === 403) {
        config = undefined;
        reloadConfig = true;
      }
      throw Error("Exchange failed (" + res.status + ")");
    }
    const data = await res.json();
    const max = action !== undefined ? 60 : debugToken ? 120 : 3600;
    if (
      typeof data.token !== "string" ||
      !data.token ||
      !Number.isInteger(data.expiresIn) ||
      data.expiresIn < 1 ||
      data.expiresIn > max
    )
      throw Error("Invalid token response");
    const expireTimeMillis = start + data.expiresIn * 1000;
    if (expireTimeMillis <= Date.now())
      throw Error("Token expired during exchange");
    failures = 0;
    return {
      token: data.token,
      expireTimeMillis,
      autoRefresh: data.autoRefresh === true,
    };
  }
  return {
    getToken: () => exchange(),
    getLimitedUseToken(action) {
      if (typeof action !== "string" || !actionPattern.test(action))
        return Promise.reject(Error("Action required"));
      return exchange(action);
    },
  };
}

export function createClientCheck(options) {
  const exchange = createProofExchange(options);
  let refresh,
    cached,
    until = 0,
    expires = 0,
    backgroundRetries = 0,
    pending,
    stopped = false;
  function schedule(delay) {
    clearTimeout(refresh);
    if (stopped) return;
    refresh = setTimeout(
      async () => {
        try {
          await client.getToken(true);
        } catch (error) {
          if (
            error instanceof ClientCheckRetryError &&
            ++backgroundRetries <= 3 &&
            Date.now() + error.retryAfterMs < expires
          )
            schedule(error.retryAfterMs);
        }
      },
      Math.max(0, delay),
    );
  }
  async function renew() {
    const result = await exchange.getToken();
    cached = result.token;
    expires = result.expireTimeMillis;
    // Avoid needless re-exchanges of short tokens or synchronized renewals.
    const remaining = Math.max(0, expires - Date.now());
    until =
      expires - Math.min(60000, remaining * (0.05 + Math.random() * 0.05));
    backgroundRetries = 0;
    if (!stopped && (options.isTokenAutoRefreshEnabled ?? result.autoRefresh)) {
      schedule(remaining * (0.45 + Math.random() * 0.1));
    }
    return cached;
  }
  const client = {
    async getLimitedUseToken(action) {
      return (await exchange.getLimitedUseToken(action)).token;
    },
    stop() {
      stopped = true;
      clearTimeout(refresh);
    },
    getToken(force = false) {
      if (!force && cached && Date.now() < until)
        return Promise.resolve(cached);
      if (!pending)
        pending = renew().finally(() => {
          pending = null;
        });
      return force
        ? pending
        : pending.catch((error) => {
            if (
              error instanceof ClientCheckRetryError &&
              cached &&
              Date.now() < expires
            )
              return cached;
            throw error;
          });
    },
  };
  return client;
}

/** @deprecated Use createClientCheck instead. */
export const createAppCheck = createClientCheck;

export const getLimitedUseToken = (client, action) =>
  client.getLimitedUseToken(action);
