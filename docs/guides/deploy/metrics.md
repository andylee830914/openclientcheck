---
title: "Verification analytics"
description: "Understand the analytics controls, retention, and how to enable reporting."
slug: "deploy/metrics"
---

## What analytics records

The Analytics page shows counts of requests and successful verifications,
plus the reasons for failures. **Token issuance** counts requests to obtain a
token; **API verification** counts checks performed by integrated APIs. These
are estimates of requests, not unique visitors. A successful verification in
Monitor mode does not mean that other failed requests were blocked.

In Settings:

- **Collect verification events**: turn collection on or off for services using
  the same shared settings. Turning it off stops future records.
- **Record website labels**: add a numbered website label to successful
  verifications without storing the raw website address.
- **How long data is kept**: Cloudflare Analytics Engine retains verification
  records for three months. Turning off collection does not erase existing data.
- **Enable playground**: separately control the optional test page and API.

## Enable reporting

Read [privacy responsibilities](../../reference/privacy.md) first. The default wrangler.json has no dataset.
To opt in, align the Worker name and other settings in deploy/wrangler.metrics.json
with your deployment. Run `npm run deploy -- --dry-run -c deploy/wrangler.metrics.json`
and then `npm run deploy -- -c deploy/wrangler.metrics.json`. Use one dedicated dataset
per app/environment. Adjust the table name in scripts/report.js if you rename the dataset.

For an API in a separate Worker in the same account use the server SDK.
Add the same analytics_engine_datasets and METRICS_ENABLED settings to that
Worker's config. Use a fixed route number (1–99) per handler. Reserve 1 for
the demo. Never derive these numbers from a URL or identity.

```js
import { apiCheck } from "@openclientcheck/server";
import { verifier } from "@openclientcheck/server";
const verify = verifier("https://check.example.com", "demo-web");
export default {
  async fetch(request, env) {
    const check = apiCheck(verify, env, {
      mode: "enforce",
      route: 2,
      origins: ["https://app.example.com"],
    });
    const decision = await check(request);
    if (!decision.allow) return new Response(null, { status: 401 });
    // Run authentication and resource authorization separately.
    return Response.json({ ok: true });
  },
};
```

Handle CORS preflights before checking. Monitor mode deliberately allows
unverified requests and returns null claims on failure. Use it only where
existing protection remains in place. The playground follows its configured API protection mode. Limited-use tokens still require verification.
Off Cloudflare, use the verifier independently or implement a synchronous
METRICS.writeDataPoint adapter for a trusted server-side collector.
No public collector or automatic remote upload is included.

Run `npm run report` on a trusted admin machine with CF_ACCOUNT_ID and
CF_ANALYTICS_TOKEN (Account Analytics Read, restricted to this account)
in the environment. Do not ship these credentials to the browser or Workers.
The SQL report estimates the last 24 hours with SUM(_sample_interval).
Issuer success counts issued tokens over exchange attempts, including
malformed and rate-limited requests. API success counts verified proofs over
checks, even in monitor mode. Neither measures unique people. Writes are
best effort. A missing dataset before the first write can cause query errors.

## Optional shared controls

No KV is required to view statistics. To enable editing, provision a dedicated
KV namespace and add the same top-level entry to deploy/wrangler.admin.json and
deploy/wrangler.metrics.json, replacing the ID.

```json
"kv_namespaces": [{"binding":"SETTINGS","id":"YOUR_NAMESPACE_ID"}]
```

Deploy the issuer with the metrics config and the admin separately. With
SETTINGS bound, an absent preference or read error disables collection.
An explicit save overrides static metrics flags. The same Settings page controls
the public API playground independently of analytics. Disabling it rejects the
page, its assets and the /protected test endpoint but leaves token issuance,
configuration and JWKS available. Keep the issuer assets' run_worker_first set
to true. With no SETTINGS binding, setting PLAYGROUND_ENABLED to "false" in
Wrangler also disables the playground. If KV is unavailable, the playground
fails closed. Workers KV is eventually
consistent. Allow time for changes to propagate. Reads add cost and latency
to the issuer's exchange, config and protected endpoints. For external
API Workers import `withSettings` from `@openclientcheck/server` and pass
`await withSettings(env)` instead of env into apiCheck on each request.
A METRICS binding is still needed to write. Switching off collection does
not delete existing events.

When **Record website labels** is on, successful verification events use the
one-based position of an allowed origin (for example, `site1` or `site2`) instead
of its address. Unsuccessful events and requests without a matching label use
`site0`. Keep the origin list order consistent across services that report to
the same dataset so those labels retain their meaning.

Remove SETTINGS only after setting the static flags to the desired values.
