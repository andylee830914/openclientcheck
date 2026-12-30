export function createAppCheck({
  issuer = location.origin,
  appId,
  siteKey,
  container,
  challenge,
  provider = "turnstile",
  debugToken,
  isTokenAutoRefreshEnabled,
}) {
  if (
    !["turnstile", "custom"].includes(provider) ||
    (!debugToken && provider === "custom" && typeof challenge !== "function")
  )
    throw Error("Configure the app provider and challenge");
  let refresh,
    stopped = false;
  let cached,
    until = 0,
    pending;
  function render() {
    return new Promise((resolve, reject) => {
      let id;
      const finish = (value) => {
        clearTimeout(timer);
        if (id !== undefined) window.turnstile.remove(id);
        if (value) resolve(value);
        else reject(Error("Challenge failed or timed out"));
      };
      const timer = setTimeout(() => finish(), 120000);
      id = window.turnstile.render(container, {
        sitekey: siteKey,
        action: "edgecheck",
        callback: finish,
        "error-callback": () => finish(),
        "expired-callback": () => finish(),
      });
    });
  }
  async function exchange(action) {
    if (
      action !== undefined &&
      (debugToken ||
        typeof action !== "string" ||
        !/^[-a-zA-Z0-9_.:]{1,64}$/.test(action))
    )
      throw Error("Invalid limited-use action");

    const response = debugToken ? "debug" : await (challenge || render)();
    const start = Date.now();
    const res = await fetch(
      issuer + "/exchange?appId=" + encodeURIComponent(appId),
      {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appId, response, debugToken, provider, action }),
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!res.ok) throw Error("Exchange failed (" + res.status + ")");
    const data = await res.json();
    if (action !== undefined) return data.token;
    until = start + (data.expiresIn - 60) * 1000;
    if (!stopped && (isTokenAutoRefreshEnabled ?? data.autoRefresh === true)) {
      clearTimeout(refresh);
      refresh = setTimeout(
        () => client.getToken(true).catch(() => {}),
        data.expiresIn * 500,
      );
    }
    cached = data.token;
    return cached;
  }
  const client = {
    getLimitedUseToken(action) {
      if (!action) return Promise.reject(Error("Action required"));
      return exchange(action);
    },
    stop() {
      stopped = true;
      clearTimeout(refresh);
    },
    getToken(force = false) {
      if (pending) return pending;
      if (!force && cached && Date.now() < until)
        return Promise.resolve(cached);
      pending = exchange().finally(() => {
        pending = null;
      });
      return pending;
    },
  };
  return client;
}

export const getLimitedUseToken = (client, action) =>
  client.getLimitedUseToken(action);
