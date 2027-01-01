---
title: "Privacy and deployment responsibilities"
description: "Review processing, retention and your application's responsibilities before deployment."
slug: "privacy"
---

These controls support a GDPR assessment. They do not establish compliance.

| Flow                      | Processing and retention                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser                   | The demo loads Turnstile on verification click. The standalone SDK holds a reusable JWT in memory, valid 2–60 minutes (30 by default). The standalone SDK has no OpenClientCheck tracking cookie or persistent browser storage. The optional Firebase adapter delegates caching to Firebase, which may persist reusable tokens in IndexedDB. Review your own embedded script load timing. |
| Worker                    | Reads IP only for installation/app rate-limit counters and checks Origin. Siteverify receives challenge and secret without an explicit remoteip field. The JWT contains origin, random jti, app, issuer and times. Keep tokens out of logs.                                                                                                                                               |
| Cloudflare                | Network services and Turnstile still process network and browser signals. Cloudflare acts as processor for protection and controller for improving detection. Review its separate notices and retention.                                                                                                                                                                                  |
| Optional Analytics Engine | One timestamped point per recorded decision. Fixed stage, result, mode, route number and site number. No IP, URL, raw hostname, user agent, token, JTI or account ID in the payload. Provider retention is three months. The 24-hour report does not shorten it.                                                                                                                          |

Turn off **Collect verification events** in the admin console for services
sharing its settings. Where shared settings are not used, set METRICS_ENABLED
to "false" or remove the binding on every participating Worker to stop new
events. This does not erase stored events. Leave analytics
off if the retention period or transfer terms do not fit. Workers Observability
is disabled in the supplied configs. Independently review platform logs,
Logpush, downstream API logs, browser monitoring and exported reports.

**Record website labels** (METRICS_SITES in deployment configuration) is off by
default. Enable it only if you need to distinguish traffic from allowed sites.
site1 means the first allowed origin, in configuration order, for successfully
issued or verified tokens only. Keep that ordering identical across Workers.
Never allocate sites or routes to individuals. Low-volume timestamps and
labels can still be linked to other records. Avoid joining datasets or
publishing small groups. Do not treat these events as guaranteed anonymous.

## Deployment responsibilities

- Document the purpose, necessity and lawful basis of abuse prevention and optional analytics separately. If relying on legitimate interests, perform a balancing assessment. Assess local device-storage rules and consent requirements. Verification is not consent to analytics.
- Provide your own notice before collection covering the controller and contacts, purposes, lawful basis, data categories, recipients, international transfers, retention, rights and complaint channels. Example notices are not substitutes.
- Review Cloudflare's DPA, subprocessors, transfer mechanisms and necessary risk assessments. EU-only storage is not guaranteed.
- Restrict report access, set export deletion deadlines and establish procedures for rights requests, incidents and periodic reviews. If per-record deletion or shorter retention is needed, do not enable Analytics Engine.

[GDPR](https://eur-lex.europa.eu/eli/reg/2016/679) ·
[Turnstile notice](https://www.cloudflare.com/turnstile-privacy-policy/) ·
[Retention](https://developers.cloudflare.com/analytics/analytics-engine/limits/) ·
[SQL API](https://developers.cloudflare.com/analytics/analytics-engine/get-started/)

## Admin console

Cloudflare Access handles administrator identities and may retain sign-in
logs separately. Review access policies, retention and account permissions.
The console checks the signed Access identity but does not write admin email
to analytics or KV. Optional KV stores three installation-wide booleans under
the metrics key until changed or deleted. KV changes can take time to propagate.
The dashboard reads aggregate buckets only. Do not publish the admin hostname
without a restrictive policy covering every path.

Managed mode adds D1 storage for app identifiers, origins, settings and
debug-token digests, random IDs and expiration. Do not use personal names as
app identifiers. Remove expired digests on schedule as described in the deployment guide.
No debug secret should appear in telemetry, URLs or screenshots.

Custom provider deployments forward the provided proof, App ID and browser
origin to a private service. Review its purposes, storage, logging, retention
and transfer requirements before enabling it. Background renewal is opt-in
and can trigger additional verification requests while a page is open.

Managed signing uses a separate issuer-only database. The current key ring
is AES-GCM encrypted with a Workers Secret. The console reads public key
identifiers and timing metadata. KEY_OPERATORS contains administrator email
addresses. Keep deployment-specific configuration private and review the
list regularly. Database backups may contain earlier encrypted key states.

Managed metrics use an installation-local random app label in blob6 for managed apps
when metrics are enabled. It identifies the registered app, not an individual user.
No action string or ticket identifier is written to Analytics Engine.
A consumed one-time token stores only its random JTI and expiry in DB.
The 60-second credential is single-use. Purge expired receipts after a
five-minute clock margin via the ten-minute cron in deploy/wrangler.apps.json.
If the job fails, rows persist until cleanup succeeds. Monitor the schedule
and account for backup retention. Never put personal data in action names.
