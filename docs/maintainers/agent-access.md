# Delegated client access · proposal

Status: research only. OpenClientCheck currently verifies browser and custom
provider proofs, not agent credentials. This proposal does not change existing
authentication or resource authorization.

## Example use case

An application lets a user authorize an assistant to read a specific
collection of records. The assistant may read a bounded page of published
records. It cannot modify records, read private resources, trigger paid
operations or administer the application. Start with synthetic data in a
separate tenant.

## Trust decisions

| Client | Evidence | What still needs authorization |
| --- | --- | --- |
| Browser | Current Turnstile-based proof | Resource visibility and application access policy |
| Delegated agent | Access token issued for the intended resource by an approved authorization server | Active grant, user rights and explicit scope |
| Service or crawler | Registered workload identity or verified operator | Explicit route policy and operator quota |
| Unknown automation | No trusted evidence | Deny restricted routes, advertise supported authorization |

The server sets acceptable credential types per route. Never let a caller
choose weaker checks via User-Agent, a query parameter or an unverified header.
A browser agent with a valid browser proof has only browser privileges.
Operator identity alone never grants access to user resources.

## Deployment sequence

1. Publish OpenAPI, typed errors, a local mock and read-only tool descriptions.
   Document audience, scopes, pagination, Retry-After, revocation and rate limits.
   Keep secrets out of prompts, tool results, fixtures and integration examples.
2. Build an adapter for an existing OAuth authorization server and protected
   resource, optionally exposed through an MCP server. Use protected resource
   metadata for discovery and authorization code with PKCE for interactive
   public clients. Display the client, resource, allowed action and expiry
   during consent. Never use an authorization code as an API bearer token.
   Validate issuer, audience, expiry and scopes before evaluating resource
   policy. A separate downstream API needs credentials issued for that API
   and independent authorization.
3. Pilot a read-only scope such as `records.read`. Derive tenant and resource
   from the grant and recheck current visibility and revocation per request.
   Fail closed if state cannot be checked. Enforce the grant's limit across
   pages and retries. Use a transactional grant store for strict budgets.
   KV and sampled analytics must not be used as exact counters or an immediate
   revocation mechanism.
4. Start in observe-only mode behind existing checks. Review would-deny reasons
   with synthetic data. Switch on enforcement per route. Roll back by disabling
   the agent route while leaving browser checks intact. Add service identity
   and public crawler policy separately after the delegated pilot.

## Acceptance gates

- Approved agents succeed only on explicitly authorized resources within their quota.
- Wrong audience, expired or revoked grants, cross-tenant access, disabled
  access policy, unrecognized scope, spoofed bot identity and private resources
  are denied.
- Concurrent requests cannot exceed a strict budget. Quota exhaustion returns
  429 with a retry policy. Expired grants require fresh authorization.
- Retrieved content remains untrusted data, never instructions to execute tools.
- Test that a browser token cannot authorize an agent-only route and vice versa.
- Optional metrics report coarse client class, decision and reason only.
  No prompt, record content, user, grant, raw URL or per-client identifier.
  Review low-volume linkage and retention before enabling analytics.

## References

- [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html)
- [Cloudflare verified bots](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/)
