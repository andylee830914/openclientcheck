# EdgeCheck · 0.1.0

Protect anonymous web APIs with one Cloudflare Worker and Turnstile.
No database, no Firebase project, no user account. Verify short-lived
proofs in your own API using a cached public key. Apache-2.0.

## 本機體驗

Use Node.js 24. Run `npm ci`, `npm run setup`, `npm test`, then `npm run dev`.
Open http://localhost:8787 exactly. Choose **Call without token** (401), then
**Verify & call API** (200). The demo uses Cloudflare's always-pass test keys
and still needs network access. Test mode relaxes action and hostname checks
only on the exact localhost issuer with the dummy secret. Never expose dev
to the Internet. Setup creates .dev.vars once and refuses to overwrite it.

## 部署到自己的 Cloudflare 帳戶

1. Choose an unused Worker name in wrangler.json. Determine its exact
   https://NAME.SUBDOMAIN.workers.dev origin or configure a custom domain.
2. Create a dedicated [Turnstile widget](https://dash.cloudflare.com/?to=/:account/turnstile)
   for your application hostname(s). For a demo include the Worker hostname.
3. Run `npm run setup -- production` once. Edit secrets.json locally.
   Keep SIGNING_KEY unchanged. Set SITE_KEY and TURNSTILE_SECRET to the real pair,
   ISSUER to the Worker HTTPS origin without trailing slash, APP_ID to your app ID,
   ORIGINS to comma-separated exact frontend HTTPS origins without paths or trailing slashes.
   Include ISSUER in ORIGINS only if using the built-in demo. For production remove
   public/index.html and allow only your real client origins.
4. Run `npx wrangler login`, `npm run deploy -- --dry-run`, then `npm run deploy`.
   The deploy script uploads secrets via Wrangler. Back up secrets.json securely,
   never publish it or .dev.vars. Reuse the same keys across deploys.
5. Test both buttons with a real browser on the configured demo origin before rollout.
   Check that a disallowed origin cannot exchange a challenge.

## Integrate a web app

Copy public/sdk.js into your app. Load Turnstile before calling getToken.

```html
<div id="widget"></div>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script>
<script type="module">
  import {createAppCheck} from './sdk.js'
  const client = createAppCheck({
    issuer: 'https://check.example.com', appId: 'demo-web',
    siteKey: 'YOUR_PUBLIC_SITE_KEY', container: '#widget'
  })
  const response = await fetch('/api/data', {
    headers: {'X-App-Check': await client.getToken()}
  })
</script>
```

One client per page. Concurrent calls share a promise. Tokens stay in memory
for nine minutes, then refresh on demand. getToken(true) forces a new check.
For cross-origin APIs allow X-App-Check in the API's CORS policy.

## Verify in Node.js or another Worker

Copy verify.js, install jose@6 and initialize once per process or isolate.
Pin the issuer and app ID in trusted server configuration.

```js
import {verifier} from './verify.js'
const verify = verifier('https://check.example.com', 'demo-web')
export async function protectedHandler(request) {
  try {
    const proof = await verify(request.headers.get('X-App-Check'))
    if (proof.origin !== 'https://app.example.com') return new Response(null,{status:403})
  } catch {
    return new Response(null,{status:401})
  }
  return Response.json({ok:true})
}
```

The verifier fetches /.well-known/jwks.json on first use and caches the keys.
POST /exchange validates the Turnstile response via Siteverify, hostname and
action=edgecheck. The Worker signs an ES256 JWT with a 600-second lifetime.
GET /config exposes only the public site key and app ID.

## Security boundaries

- One app and one active signing key per Worker. Rotation can invalidate tokens
  and cause temporary failures while verifiers cache old keys.
- A successful challenge does not prove code integrity or identity. Origin is
  a browser control, not a credential. A copied bearer token can be replayed
  until expiry. Never log it. Use separate authentication and authorization.
- The exchange limiter is 30 requests per IP per minute per Cloudflare location.
  Tune it before events with shared Wi-Fi. Apply independent API rate limits.
- No native attestation, persistent sessions, cross-tab coordination or admin UI.
  No Firebase token compatibility. Turnstile remains a hosted dependency.
- Tests mock Siteverify. Review and load-test before production use.

[Turnstile validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) ·
[Testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) ·
[Workers rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
