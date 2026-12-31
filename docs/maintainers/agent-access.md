# AI-friendly OpenClientCheck · proposal

Status: design only. v0.3.0 does not accept agent credentials.
No change to Connyaku, Firebase App Check or existing viewer tickets.

## First use case

An attendee pairs an assistant to read a single talk's published captions.
The assistant may read a bounded page of finalized captions. It cannot change
talks, fetch rehearsal material, publish captions, invoke a paid model or
administer the event. Start against synthetic sessions in a separate tenant.

## Trust decisions

| Client | Evidence | What still needs authorization |
| --- | --- | --- |
| Web viewer | Current Turnstile-based proof | Session visibility and viewer ticket |
| Delegated agent | Access token issued for the MCP resource by an approved authorization server | Active pairing, attendee rights and explicit scope |
| Service or crawler | Registered workload identity or verified operator | Explicit public route policy and operator quota |
| Unknown automation | No trusted evidence | Deny restricted routes, advertise supported authorization |

The server sets acceptable credential types per route. Never let a caller
choose weaker checks via User-Agent, a query parameter or an unverified header.
A browser agent with a valid browser proof has only browser privileges.
Operator identity alone never grants attendee access.

## Deployment sequence

1. Publish OpenAPI, typed errors, a local mock and read-only tool descriptions.
   Document audience, scopes, pagination, Retry-After, revocation and rate limits.
   Keep secrets out of prompts, tool results, fixtures and integration examples.
2. Build an adapter for an existing OAuth authorization server and MCP resource.
   Use protected resource metadata for discovery and authorization code with PKCE
   for interactive public clients. Display the client, talk, allowed action and
   expiry during pairing. Never use the pairing code as an API bearer token.
   Validate issuer, audience, expiry and scopes before evaluating resource policy.
   Keep the current MCP token at its intended resource. A downstream API needs
   credentials issued for that API and independent authorization.
3. Pilot captions.read only. Resolve tenant and talk from the grant and recheck
   current visibility and revocation per request. Fail closed if state cannot
   be checked. Enforce the existing caption limit across pages and retries.
   Use a transactional grant store for strict budgets. KV and sampled analytics
   must not be used as exact counters or an immediate revocation mechanism.
4. Start in observe-only mode behind existing checks. Review would-deny reasons
   with synthetic data. Switch on enforcement per route. Roll back by disabling
   the agent route while leaving browser checks intact. Add service identity
   and public crawler policy separately after the delegated pilot.

## Acceptance gates

- Approved agent succeeds only on the paired session within its quota.
- Wrong audience, expired/revoked grant, cross-tenant access, disabled MCP,
  unrecognized scope, spoofed bot identity and private rehearsal are denied.
- Concurrent requests cannot exceed a strict budget. Quota exhaustion returns
  429 with a retry policy. Expired grants require fresh authorization.
- Caption text remains untrusted data, never instructions to execute tools.
- Test that a browser token cannot authorize an agent-only route and vice versa.
- Kumo reports coarse client class, decision and reason only when enabled.
  No prompt, transcript, user, grant, pairing code, raw URL or client identifier.
  Review low-volume linkage and retention before enabling analytics.

## References

- [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html)
- [Cloudflare verified bots](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/)
