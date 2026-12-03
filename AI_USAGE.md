# AI usage

This file says honestly which AI tools the team used to build VoroniX, for what, and what we checked or changed by hand. It covers building the project. The AI that runs **inside** the product (it answers clients) is described at the end.

## How to see it in the history

Everything AI wrote reached the repository through a person's review and a pull request. Git keeps the trace:

| Trace in git | Count on `main` (2026-12-04) | Meaning |
|---|---|---|
| Commits with author `Claude` | 39 | Claude Code wrote the change in a session started by Yernazar; he read the diff, ran the tests and merged the pull request. |
| Commits by a team member with the trailer `Co-Authored-By: Claude` | 26 by Yernazar, 3 by Kamila | The member and Claude wrote the change together. |
| Commits by Inzhu, Alua, Akbota and Amirkhan | no AI trailer | Their own AI use, if any, is described by each of them in their individual report. |

Count it yourself: `git log --format='%an | %(trailers:key=Co-Authored-By,valueonly)' | sort | uniq -c`.

## Tools, tasks and checks

| AI tool | Used for | What we checked or changed |
|---|---|---|
| **Claude Code** with **Claude Opus 5.5** (Anthropic, Claude Pro plan), used by Yernazar (24B031629) | First version of the monorepo (API, database migrations, web CRM), the AI tool loop and the offline rule engine, accounts and sign-in, schema per business, reminders, data import, the Bitrix-style Ocean design, the Team and roles admin page, tests, README and docs. | Every change was run locally and in CI before merge (now 353 automated tests). Yernazar decided the design and the rules, for example that the AI never runs SQL itself and only calls 7 CRM tools (`apps/api/src/ai/tools.ts`). Things we caught and changed: a first RBAC test assumed the accountant gets 403 on `/api/clients`, but role checks only cover whole areas (integrations, SQL, import, team), so the test was rewritten and the gap is listed as a known problem; the seeded demo owner could not sign in after email verification was added, found while preparing this report and fixed in `apps/api/src/db/seed.ts`; design passes that removed gradients were rejected and redone without losing the design. |
| **Claude Code**, used by Kamila (24B031683) | The AI data server (`apps/data-server`): AI data in the CRM's PostgreSQL, one client across many messengers, a business analytics dashboard and database backup (commits 3d197d1, a3c86a0, 248c26f). | Kamila ran the data server against the shared PostgreSQL and merged it into this repository as PR #46, keeping her commit history. |
| **Claude** (chat), used by Yernazar | Competitor research and wording for `docs/project.md` and the reports. | Every fact about Bitrix24, Altegio and Fresha was read again on their official pages (links in `docs/project.md`); facts a page did not state are marked "not stated" instead of guessed. |
| **Claude Code**, for the diagrams | `docs/diagrams/use-case.svg`, `er-diagram.svg`, `architecture.svg` drawn as SVG code. | The ER diagram was built from the live database (`information_schema` primary and foreign keys after all migrations), not from memory; actors and use cases were matched to real screens and to `apps/api/src/auth/rbac-policy.ts`. |
| **Anthropic API** (paid tokens), used by Yernazar | The Claude engine inside the product: live tests of the AI administrator answering clients through the 7 CRM tools. | The key is kept only in `.env` (ignored by git) and the host settings, never in the repository; replies were checked against the prices and free times in the database. |
| **ChatGPT Pro** (OpenAI, Codex CLI), on Yernazar's computer | Design exploration: two extra CRM design variants and background image ideas for the landing page. | Only used for ideas; none of those files are in this repository. |
| **Google Flow** (Veo 3.1 Lite), by Yernazar | A landing hero video (PR #38). | Reviewed frame by frame; the old landing with the video was later removed (commit f241422) and replaced by the current landing. |

## Rules we kept

- No secrets in prompts or in the repository. Keys go only into `.env` (ignored by git) or the host's settings; `.env.example` has empty values.
- AI output is a draft: a person reads the diff, runs `npm test` and opens the screen before merge.
- Facts (prices, laws, competitors) are checked on official sources. If we could not confirm something, we say so.

## AI inside the product (runtime, not development)

VoroniX answers clients with one of these engines, chosen per business in Business setup: Claude through the Anthropic API or Gemini through the Google Gemini API (only when the business or server sets a key), **VoroniX AI** (our own intent model in `apps/voronix-ai`, trained by the team on client phrases in Russian, Kazakh and English), or built-in rules that need no key. In every case the AI gets only the business's own data from the backend and can act only through the 7 CRM tools.
