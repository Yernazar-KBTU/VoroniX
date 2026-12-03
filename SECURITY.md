# Security policy

## Reporting a problem

Please **do not open a public issue** for a security problem. Use GitHub's private report instead: **Security → Report a vulnerability** on this repository. Describe what you found, how to reproduce it and what an attacker could do. We try to answer within a week.

## What we protect

- **Separate data per business:** every business has its own PostgreSQL schema; a query without a business fails.
- **Roles:** owner, administrator, accountant and master, checked on the server (`apps/api/src/auth/rbac-policy.ts`), with an audit log of changes.
- **Passwords** are stored as scrypt hashes; sessions are HttpOnly cookies; sign-in is rate limited.
- **Integration keys** (Telegram, Claude, Gemini, Kaspi) are encrypted at rest and can be rotated (see [docs/setup.md](docs/setup.md)).
- **Webhooks** are checked with a per-business secret or the provider's signature; payment events are idempotent.
- **The AI** never runs SQL and acts only through 7 CRM tools.

More detail: [docs/security-architecture.md](docs/security-architecture.md).

## Supported versions

Only the latest `main` gets security fixes.
