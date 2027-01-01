# Contributing to OpenClientCheck

Thanks for contributing! Keep changes focused, use clear English, and open a pull request for review before merging.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for every non-merge commit:

```text
<type>[optional scope]: <description>
```

Use a short, imperative description. Add a body when the reason for the change is not obvious.

- `feat`: introduce a feature
- `fix`: correct a bug
- `docs`: update documentation
- `refactor`: improve code without changing behavior
- `test`: add or update tests
- `ci`: change continuous integration
- `build`: change dependencies or build tooling
- `perf`: improve performance
- `style`: change formatting without affecting behavior
- `chore`: perform routine maintenance

Examples:

```text
feat(admin): add allowed-origin tags
fix(web): reuse concurrent token requests
docs: clarify token verification
chore(deploy): update OpenClientCheck
```

For a breaking change, use `!` after the type or scope and explain the impact in a `BREAKING CHANGE:` footer when appropriate.

Use the same format for pull request titles and squash-merge commit messages. Standard, automatically generated merge commit messages are exempt. Do not rewrite shared Git history just to fix a commit message.

## Before opening a pull request

Use Node.js 24 and run the checks relevant to your change:

```sh
npm ci
npm test
npm run typecheck
npm run admin:build
npm run pack:check
```

Run relevant browser tests locally for UI changes. Update the documentation when behavior or settings change. Keep the README focused on getting started; put version-specific changes in release notes.

Never commit secrets, private keys, production credentials, or deployment-specific configuration from another installation.
