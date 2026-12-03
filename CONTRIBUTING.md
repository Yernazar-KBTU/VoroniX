# Contributing to VoroniX

Thank you for helping. VoroniX is built by a student team, and every change goes through a pull request.

## Start

1. Install **Node.js 20+** and **PostgreSQL 16** (or use Docker), then follow [How to run it](README.md#how-to-run-it).
2. Create a branch from the latest `main`: `git checkout -b feature/short-name`.
3. Make the change and run the checks below.
4. Open a pull request and fill in the template.

## Checks before a pull request

```bash
npm run typecheck   # TypeScript in the API and VoroniX AI
npm run build       # web, API and VoroniX AI
npm test            # all tests; needs PostgreSQL and uses the database crm_test
```

CI runs the same three commands on every pull request, and a pull request is merged only when they pass.

## Rules we keep

- **Build on the latest `main`** and never remove or rewrite a teammate's commits. Resolve conflicts by keeping both changes.
- **No secrets in the repository.** Keys go only into `.env` (ignored by git) or the host's settings. `.env.example` keeps empty or demo values.
- **The AI never runs SQL itself.** It acts only through the 7 CRM tools in `apps/api/src/ai/tools.ts`.
- **Database rules stay in the database:** new tables get primary keys, foreign keys and CHECK constraints in a new migration under `db/migrations/` (never edit a migration that is already on `main`).
- **Every user-facing text goes through `t()`** in `apps/web/src/i18n.js` and gets Russian and Kazakh versions.
- **Tests come with the change:** a new route or rule gets a unit or integration test in `apps/api/test/`.
- **AI-assisted work** is reviewed by a person before merge and noted in the commit (`Co-Authored-By`). See [AI_USAGE.md](AI_USAGE.md).

## Where things live

See [Project structure](README.md#project-structure) and [docs/setup.md](docs/setup.md). One-off maintenance scripts are in `scripts/` (for example `scripts/apply-rbac-patch.mjs`, the one-time patch that added roles and payment security; run it from the repository root).
