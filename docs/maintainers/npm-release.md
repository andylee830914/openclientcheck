# SDK release checklist

The issuer deployment, GitHub release, and npm publication are separate.
Ordinary pushes and pull requests never publish npm packages.

## Verify and pack

Use Node.js 24 and npm 11.21.3 (or a compatible newer version supporting
staged publishing). From a clean checkout of the reviewed main commit:

```sh
npm ci
npm test
npm run typecheck
npm run test:worker:signing
npm run sdk:pack -- --version 0.8.0 --output ./sdk-artifacts
```

The pack command checks all four manifests, enforces explicitly listed
files, creates tarballs, and installs them in a new consumer project to
verify imports without workspace links. The output directory must be empty.
Inspect the tarballs before publishing. Keep package versions aligned and
update the release notes under [releases](releases/).

## First release (completed for v0.8.0)

The four SDKs are now available on npm and the [v0.8.0 release](https://github.com/andylee830914/openclientcheck/releases/tag/v0.8.0) is published. Do not repeat first-release commands for an existing version. The following procedure is retained for reference.

The npm organization must exist, the maintainer must have publish access,
and the npm account must have 2FA enabled. New packages cannot be configured
as trusted publishers until the package exists. Staging a new package
creates a public placeholder; to avoid that, publish the verified first
release interactively after approval:

```sh
npm login --registry=https://registry.npmjs.org/
npm whoami --registry=https://registry.npmjs.org/
npm publish ./sdk-artifacts/openclientcheck-web-0.8.0.tgz --access public
npm publish ./sdk-artifacts/openclientcheck-server-0.8.0.tgz --access public
npm publish ./sdk-artifacts/openclientcheck-firebase-0.8.0.tgz --access public
npm publish ./sdk-artifacts/openclientcheck-hono-0.8.0.tgz --access public
```

Publish web and server first: the adapters depend on those versions.
Complete interactive 2FA when npm requests it. If a command fails, verify
the registry before retrying; never overwrite an existing version.
Check all four npm package pages and install the public versions in an
isolated consumer. Then create the corresponding Git release with the
version's release notes.

## Subsequent releases with GitHub Actions

In the npm settings of **each of the four public packages**, configure a
[Trusted Publisher](https://docs.npmjs.com/trusted-publishers/):

- Provider: GitHub Actions
- Owner: `andylee830914`
- Repository: `openclientcheck`
- Workflow: `sdk-release.yml`
- Environment: leave empty
- Allowed operation: stage publish only

Do not add an npm write token to GitHub secrets. Configure the trust relationship
near an actual release; npm may expire unvalidated configurations after two days.
Once validated, disallow traditional publishing tokens for these packages.

On the upstream repository's main branch, open Actions → SDK release → Run
workflow. Enter the exact version already committed in all manifests and select
`all`. The workflow reruns tests, checks and packs the artifacts, then submits
them for [staged publishing](https://docs.npmjs.com/staged-publishing/).
It cannot run on downstream deployment repositories, feature branches, or
ordinary merges. It never calls direct publish. The OIDC permission is limited to the staging job, which consumes only the verified archives; project dependencies and tests run in the separate verification job.

Review the staged versions on npmjs.com, including provenance, and approve
with 2FA, first web and server, then firebase and hono. A stage is not a public
release. If a run partially succeeds, inspect the current staged versions
and use the single-package input only for missing stages. Never blindly
rerun all packages after a partial failure.

Record the release in the version's separate notes and GitHub release.
Confirm that SDK installation guides and the public release links remain current.
