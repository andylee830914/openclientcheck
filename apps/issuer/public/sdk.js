// The Worker and both browser SDKs share exactly one exchange implementation.
const actionPattern = /^[-a-zA-Z0-9_.:]{1,64}$/;
let turnstileLoading;
// Avoid overlapping dialogs (even when multiple SDK clients share a page).
let widgetQueue = Promise.resolve();

function throwIfCanceled(signal) {
  if (signal?.aborted)
    throw (
      signal.reason ?? new DOMException("Verification canceled", "AbortError")
    );
}
function exchangeSignal(canceled) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () =>
      controller.abort(new DOMException("Exchange timed out", "TimeoutError")),
    12000,
  );
  const abort = () => controller.abort(canceled.reason);
  canceled?.addEventListener("abort", abort, { once: true });
  if (canceled?.aborted) abort();
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timeout);
      canceled?.removeEventListener("abort", abort);
    },
  };
}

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

function createVerificationOverlay(onCancel) {
  const dialog = document.createElement("dialog");
  if (typeof dialog.showModal !== "function") return null;
  // Keep the same connected widget container for the lifetime of the challenge.
  // CSS visibility is restored before Cloudflare enters interactive mode.
  Object.assign(dialog.style, {
    position: "fixed",
    inset: "0",
    margin: "0",
    width: "100%",
    height: "100%",
    maxWidth: "none",
    maxHeight: "none",
    border: "0",
    padding: "16px",
    boxSizing: "border-box",
    display: "grid",
    placeItems: "center",
    overflow: "auto",
    overscrollBehavior: "contain",
    visibility: "hidden",
    pointerEvents: "none",
    background: "Canvas",
    color: "CanvasText",
    colorScheme: "light dark",
    fontFamily: "system-ui, sans-serif",
  });
  dialog.style.backgroundColor = window.matchMedia?.(
    "(prefers-color-scheme: dark)",
  ).matches
    ? "rgba(20,22,26,.72)"
    : "rgba(246,247,249,.72)";
  dialog.style.backgroundColor = "color-mix(in srgb, Canvas 68%, transparent)";
  dialog.style.backdropFilter = "blur(3px)";
  if (globalThis.CSS?.supports("height", "100dvh"))
    dialog.style.height = "100dvh";
  dialog.setAttribute("aria-label", "Security check");
  const descriptionId =
    "occ-verification-description-" +
    (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2));
  dialog.setAttribute("aria-describedby", descriptionId);
  const panel = document.createElement("section");
  Object.assign(panel.style, {
    width: "100%",
    maxWidth: "384px",
    boxSizing: "border-box",
    padding: "28px 18px 18px",
    background: "Canvas",
    borderRadius: "18px",
    border: "1px solid color-mix(in srgb, CanvasText 12%, Canvas)",
    boxShadow: "0 10px 32px rgba(0,0,0,.07)",
    textAlign: "center",
    display: "grid",
    justifyItems: "center",
    gap: "12px",
  });
  const mark = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  mark.setAttribute("viewBox", "0 0 24 24");
  mark.setAttribute("aria-hidden", "true");
  mark.setAttribute("width", "30");
  mark.setAttribute("height", "30");
  const outline = document.createElementNS(mark.namespaceURI, "path");
  outline.setAttribute(
    "d",
    "M12 3 5 6v5c0 4.5 2.6 7.6 7 10 4.4-2.4 7-5.5 7-10V6l-7-3Z",
  );
  outline.setAttribute("fill", "none");
  outline.setAttribute("stroke", "currentColor");
  outline.setAttribute("stroke-width", "1.5");
  outline.setAttribute("stroke-linejoin", "round");
  mark.append(outline);
  Object.assign(mark.style, { marginBottom: "2px", opacity: ".72" });
  const heading = document.createElement("h1");
  heading.textContent = "Security check";
  heading.tabIndex = -1;
  Object.assign(heading.style, {
    margin: "0",
    fontSize: "22px",
    fontWeight: "600",
    lineHeight: "1.25",
  });
  const status = document.createElement("p");
  status.id = descriptionId;
  status.textContent = "Complete the security check to continue.";
  status.setAttribute("role", "status");
  Object.assign(status.style, {
    margin: "0",
    fontSize: "14px",
    lineHeight: "1.55",
    opacity: ".8",
  });
  const target = document.createElement("div");
  Object.assign(target.style, {
    maxWidth: "100%",
    minHeight: "0",
    marginTop: "8px",
  });
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  Object.assign(cancel.style, {
    font: "inherit",
    fontSize: "14px",
    minHeight: "44px",
    padding: "8px 18px",
    color: "CanvasText",
    background: "transparent",
    border: "0",
    textDecoration: "underline",
    textUnderlineOffset: "3px",
    cursor: "pointer",
  });
  panel.append(mark, heading, status, target, cancel);
  dialog.append(panel);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    onCancel();
  });
  cancel.addEventListener("click", onCancel);
  document.body.append(dialog);
  let previousFocus;
  let shown = false;
  return {
    target,
    show() {
      if (shown) return;
      previousFocus = document.activeElement;
      dialog.style.visibility = "visible";
      dialog.style.pointerEvents = "auto";
      dialog.showModal();
      shown = true;
      heading.focus({ preventScroll: true });
    },
    verifying() {
      if (shown) status.textContent = "Verifying…";
    },
    dispose() {
      if (dialog.open) dialog.close();
      dialog.remove();
      // Restore focus only if the browser did not already do so, and do not
      // interrupt a later interaction elsewhere on the page.
      if (
        shown &&
        previousFocus?.isConnected &&
        (!document.activeElement || document.activeElement === document.body)
      )
        previousFocus.focus?.({ preventScroll: true });
    },
  };
}

async function renderChallenge(siteKey, container, appearance, controller) {
  const { signal } = controller;
  const turnstile = await loadTurnstile();
  throwIfCanceled(signal);
  let owned, overlay;
  let target = container;
  if (!target) {
    if (!document.body)
      await new Promise((resolve) =>
        document.addEventListener("DOMContentLoaded", resolve, { once: true }),
      );
    throwIfCanceled(signal);
    overlay = createVerificationOverlay(() =>
      controller.abort(new DOMException("Verification canceled", "AbortError")),
    );
    if (overlay) target = overlay.target;
    else {
      // Older browsers without native modal dialogs keep inline interaction.
      target = owned = document.createElement("div");
      document.body.append(owned);
    }
  }
  return new Promise((resolve, reject) => {
    let id;
    let finished = false,
      disposed = false;
    let timer;
    const removeWidget = () => {
      if (id !== undefined) {
        try {
          turnstile.remove(id);
        } catch {}
        id = undefined;
      }
    };
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      removeWidget();
      owned?.remove();
      overlay?.dispose();
    };
    const fail = (error = Error("Challenge failed or timed out")) => {
      if (finished) return;
      finished = true;
      dispose();
      reject(error);
    };
    const abort = () => {
      if (finished) dispose();
      else fail(signal.reason);
    };
    const success = (response) => {
      if (finished) return;
      if (!response) return fail();
      finished = true;
      clearTimeout(timer);
      removeWidget();
      overlay?.verifying();
      // Keep the modal open until the issuer actually returns a valid JWT.
      resolve({ response, dispose });
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) return abort();
    timer = setTimeout(() => fail(), 120000);
    try {
      id = turnstile.render(target, {
        sitekey: siteKey,
        action: "openclientcheck",
        appearance,
        "response-field": false,
        theme: "auto",
        ...(overlay
          ? { size: window.innerWidth < 380 ? "compact" : "normal" }
          : {}),
        "before-interactive-callback": () => {
          if (!finished && !disposed) {
            try {
              overlay?.show();
            } catch (error) {
              fail(error);
            }
          }
        },
        callback: success,
        "error-callback": () => fail(),
        "expired-callback": () => fail(),
        "timeout-callback": () => fail(),
        "unsupported-callback": () =>
          fail(Error("Verification is not supported by this browser")),
      });
      // Some adapters call back synchronously before returning the widget id.
      if (finished) removeWidget();
    } catch (error) {
      fail(error);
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
  appearance = "interaction-only",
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
  if (
    !["always", "execute", "interaction-only"].includes(appearance) ||
    (!container && appearance !== "interaction-only")
  )
    throw Error("Appearance override requires a custom container");
  let activeController,
    generation = 0;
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
  async function fetchProof(url, init, canceled) {
    ready();
    let response;
    try {
      response = await fetch(url, init);
    } catch {
      throwIfCanceled(canceled);
      throw block(503);
    }
    throwIfCanceled(canceled);
    if (response.status === 429 || response.status >= 500)
      throw block(response.status, response);
    return response;
  }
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
    const epoch = generation;
    const cfg = await settings();
    if (epoch !== generation)
      throw new DOMException("Verification canceled", "AbortError");
    if (debugToken || challenge) {
      const response = debugToken ? "debug" : await challenge();
      if (epoch !== generation)
        throw new DOMException("Verification canceled", "AbortError");
      return submit(action, cfg, response);
    }
    const next = widgetQueue.then(async () => {
      ready();
      if (epoch !== generation)
        throw new DOMException("Verification canceled", "AbortError");
      const controller = new AbortController();
      activeController = controller;
      let widget;
      try {
        widget = await renderChallenge(
          cfg.siteKey,
          container,
          appearance,
          controller,
        );
        return await submit(action, cfg, widget.response, controller.signal);
      } finally {
        widget?.dispose();
        if (activeController === controller) activeController = undefined;
      }
    });
    widgetQueue = next.catch(() => {});
    return next;
  }

  async function submit(action, cfg, response, canceled) {
    throwIfCanceled(canceled);
    if (typeof response !== "string" || !response)
      throw Error("Challenge returned no proof");
    const deadline = exchangeSignal(canceled);
    try {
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
          signal: deadline.signal,
        },
        canceled,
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
      throwIfCanceled(canceled);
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
    } finally {
      deadline.dispose();
    }
  }
  return {
    getToken: () => exchange(),
    stop() {
      generation++;
      activeController?.abort(
        new DOMException("Verification canceled", "AbortError"),
      );
    },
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
      exchange.stop();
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
  // Explicit opt-in prefetches a token, like Firebase App Check. Keep the
  // default lazy: the issuer policy is learned only on the first exchange.
  // An immediate API call joins the same in-flight exchange. Background
  // failures must not become unhandled rejections or bypass the normal guard.
  if (options.isTokenAutoRefreshEnabled === true) {
    queueMicrotask(() => {
      if (!stopped) void client.getToken().catch(() => {});
    });
  }
  return client;
}

/** @deprecated Use createClientCheck instead. */
export const createAppCheck = createClientCheck;

export const getLimitedUseToken = (client, action) =>
  client.getLimitedUseToken(action);
