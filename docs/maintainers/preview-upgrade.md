# Earlier preview upgrade

## Preview rename

OpenClientCheck uses the new resource names and token identifiers from its first
deployment. The earlier unpublished preview was not deployed. For development,
use a fresh local test database and fresh temporary keys rather than reusing
pre-rename local state. Never modify an unrelated
database or rotate existing production application credentials.

For the earlier unpublished preview, replace imports from the old package scope
with `@openclientcheck/*`. The Firebase adapter now exports
`OpenClientCheckProvider` and `getOpenClientCheckLimitedUseToken`; the Hono
adapter exports `openClientCheck` and `OpenClientCheckVariables` and exposes
claims under `openclientcheck`. The standalone SDK also retains the earlier `createAppCheck` alias. The default
`X-App-Check` header is unchanged. Use matching issuer and verifier versions;
pre-rename preview tokens are not supported.

The configuration path upgrade is documented in [staging and validation](../guides/deploy/staging.md#updating-an-earlier-local-configuration). Preserve existing resource IDs and private keys.
