# Security

OpenClientCheck provides application attestation, not user authentication or proof of
code integrity. Do not treat a valid JWT as authorization to perform an action.
Configure independent authentication, resource authorization and rate limits.

## Reporting vulnerabilities

Use the repository's private security reporting feature when available. If it
is unavailable, open an issue requesting a private reporting channel without
including exploit details, secret keys, credentials, or user data.

Test only infrastructure you own or have permission to test. Use isolated
staging installations and bounded traffic, never production applications.

## Operational boundaries

Keep signing keys, provider secrets, API tokens and debug secrets out of Git,
logs and client code. Validate origin and action against trusted configuration.
Limited-use tokens require shared atomic D1 consumption. Key rotation must retain
the documented overlap. Read the [deployment guide](docs/deployment.md) and
[privacy considerations](PRIVACY.md).
