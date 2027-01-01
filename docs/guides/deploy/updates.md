---
title: "Update an installation"
description: "Propose and review an upstream version update without replacing deployment resources."
slug: "deploy/updates"
---

## GitHub-managed installations

Deploy to Cloudflare creates an independent repository, not a fork. Do not run
the deploy button again to upgrade an existing installation.

Use the [latest stable release](https://github.com/andylee830914/openclientcheck/releases/latest) for production updates.

If the imported repository does not contain the Sync Upstream workflow, copy
`deploy/sync-upstream-entry.yml` to `.github/workflows/sync-upstream.yml` from
the reviewed upstream source, together with `scripts/sync-upstream.js`.
Commit those files to the deployment repository. In its GitHub settings,
under Actions → General → Workflow permissions, enable "Allow GitHub Actions
to create and approve pull requests". The workflow only creates PRs; it does
not approve or merge them.

1. Open Actions → Sync Upstream → Run workflow on the default branch.
2. Select `latest` or a published stable tag such as `v0.8.0`. For an existing
   installation without recorded provenance, the updater verifies a matching
   release; if that is unavailable, provide the exact original upstream commit.
   An explicit reviewed preview commit is optional and is not a stable release.
3. The workflow applies the upstream changes on a separate branch, runs the
   upstream tests and verifies the installation build, and opens an update PR.
   If a resource binding or local code conflicts, it stops for review.
4. Review the PR, release notes and any new resource requirements. Back up the
   database before schema changes. Preserve Worker names, domain routes,
   database IDs and all Worker Secrets.
5. Merge when ready. Cloudflare Workers Builds deploys the issuer using its
   normal build command, which applies pending native D1 migrations.
   If the separate admin is connected to the same repository, configure its
   own build and deploy commands, using its own reviewed deployment config.

The updater never deploys, pushes to the default branch, rotates keys, or
changes Access policies. The provenance record is updated in the PR. Inspect
upstream workflow changes separately; the installed workflow is not
automatically overwritten. For a failed update, review the conflict rather
than replacing the installation with a fresh copy. Rolling back code does
not roll back database migrations.

## Update SDKs in your application

The issuer and the SDKs are released separately. When updating an issuer, review its release notes and update the npm dependencies used by your application. For example, to install an exact matching version:

```sh
npm install @openclientcheck/web@0.8.0
# In your API project:
npm install @openclientcheck/server@0.8.0
```

For Firebase or Hono integrations, update `@openclientcheck/firebase` or `@openclientcheck/hono` instead. The adapters include matching SDK dependencies. Test token acquisition and verification before rolling out.

## Local review

With a clean Git worktree:

```sh
npm run upgrade -- --release latest
git diff --cached
```

The command stages the proposed changes without pushing or committing. Review
and test them on your own branch before merging.
