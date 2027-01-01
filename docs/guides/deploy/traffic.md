---
title: "Traffic and cost protection"
description: "Choose rate-limit profiles and understand Cloudflare usage."
slug: "deploy/traffic"
---

OpenClientCheck is designed for both Workers Free and Paid without requiring
Durable Objects, KV, a paid WAF plan, or per-request database counters.

## Traffic profiles

The five profiles are available in both Simple and Managed mode. Standard is
the default regardless of plan. In the admin console, open **Applications**
and select a **Traffic profile** from Low to Maximum. Values are requests per minute, **per
Cloudflare location**, not strict global quotas.

| Profile   | Per app and IP | Per app |
| --------- | -------------: | ------: |
| Low       |            120 |     300 |
| Standard  |            600 |   1,200 |
| High      |          1,500 |   3,000 |
| Very High |          3,000 |   6,000 |
| Maximum   |          6,000 |  12,000 |

Two mandatory issuer bindings limit all incoming Worker requests to 6,000 per
IP per minute and 12,000 total per minute per location by default. These
ceilings apply before database/provider work, including malformed input. The
selected profile applies to exchange attempts for a known app, before
Siteverify or key operations; it counts attempts, not just successful proofs.
A shared IP is not by itself evidence of abuse. For example, a thousand
attendees sharing one public IP and requesting tokens within one minute
would exceed Standard's per-IP limit of 600. High allows 1,500 attempts for
that app and IP at a location. Allow headroom for retries and other requests. Turnstile Managed mode makes
the actual browser-risk decision; Siteverify must accept a fresh single-use
challenge, exact hostname and action. There is no fail-open issuance.

Customize each binding's `simple.limit` in the issuer Wrangler config.
Keep period 60, unique namespace IDs, and all required bindings. The Admin
selects an already-deployed profile per app immediately without redeploying or
receiving Cloudflare API credentials. The guided Admin installer reads
numeric labels and ceilings directly from the issuer configuration. After
retuning and deploying issuer bindings, re-run the same `admin:setup` plan and
`--apply` to refresh displayed values without changing Access or D1. Manual
Admin configurations must copy the issuer's profile metadata. The issuer
ceiling always takes precedence when a profile is larger than it.

Simple mode selects `RATE_PROFILE` in its Worker vars. A missing/erroring
limiter fails closed; there is no disable switch. Rate-limited exchanges
return 429 and Retry-After. The SDK applies cooldown and jitter and does not
re-use a challenge token. The outer issuer key includes its pinned identity
so separate installations do not share counters.

Existing deployments: apply native registry migration 0004 before deploying
the updated issuer/Admin, preserve signing keys and app TTLs, and merge the
new ratelimit bindings into any generated configs. Legacy 10/30/60 policies
map to Low/Standard/High, respectively. Do not re-seed or create another app.

## Free plan sizing

Workers Free includes 100,000 Worker invocations per account per day and
10 ms CPU per invocation. D1 Free includes 5 million rows read and 100,000
rows written per account per day. At the daily limit requests or queries
fail until the quota resets; the limits are shared across apps. Check current
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).

At a 30-minute reusable token lifetime, a six-hour event with 1,000 open
viewers renewing on demand may need roughly 12,000–13,000 exchanges if each
holds a single SDK client. Include config, preflights, reconnections, reloads,
JWKS requests, Admin activity and other account workloads. The consumer API
has its own request cost. Opt-in auto-refresh creates more exchanges.
No guarantee of free-tier operation follows from the rate profiles alone.

- Static assets are served directly, not through issuer code. Protected Admin
  assets deliberately still pass through Access checks.
- Reusable JWTs are not persisted in D1; use a long-lived verifier instance
  with cached JWKS in the consumer API. Only limited-use receipts are written.
- Config metadata has short private browser caching; credential responses
  remain no-store. Browser preflight permission is briefly cacheable but
  each actual request is independently validated.
- Keep optional metrics/observability disabled unless needed. Never log
  tokens, IPs or per-visitor histories.

## Protect the bill

Worker bindings reduce downstream work, but **every request that already
invoked a Worker can count toward usage, including a 429**. Local approximate
rate limits cannot guarantee a bill or a worldwide daily allowance.

For public production, use your own Cloudflare Custom Domain and a zone WAF
rate-limit rule where supported to reject abnormal traffic before invocation;
disable alternative workers.dev/preview entrances so they do not bypass the
rule. Keep thresholds compatible with shared Wi-Fi. Do not attach Access to
the public issuer. The Free/basic deployment does not require a paid WAF plan.

On Paid, set a measured CPU limit (for example 50 ms as a starting point,
adjust after real validation) in the issuer's Wrangler `limits.cpu_ms` or
dashboard. Do not add a Paid-only limit to the Free template. Configure
account-level spending alerts and optionally a [Workers spending limit](https://developers.cloudflare.com/workers/platform/spend-management/).
A limit interrupts all Workers in that account, may overshoot while usage
reporting catches up, and does not cover D1 or other products. An independent
account isolates staging/production while a shared budget can interrupt
other applications. See [billing controls](https://developers.cloudflare.com/billing/manage/spend-management/).

Do not introduce per-invocation D1 writes or Durable Objects just for a basic
rate limiter. For strict application-specific quotas on a costly operation,
the consumer service must enforce its own budget, authorization and
idempotency; local Worker rate limiting alone is not a billing cap.

## Verification

The deterministic unit test models 1,000 arrivals from one shared IP in a
single window, proves all fit High and larger profiles, and checks malformed
input, unavailable bindings and 429 cooldown without calling cloud resources.
Real Cloudflare counters are approximate. Test genuine Turnstile and measure
Free CPU/invocation usage in the isolated staging deployment; the test is not
a live load test or a promise that a deployment fits a daily quota.
