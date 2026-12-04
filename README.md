<p align="center">
  <img src="docs/readme-banner.jpg" alt="VoroniX: the AI administrator for businesses that work by appointment" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Yernazar-KBTU/VoroniX/actions/workflows/ci.yml"><img src="https://github.com/Yernazar-KBTU/VoroniX/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/tests-353%20passing-2ea44f" alt="353 tests passing">
  <img src="https://img.shields.io/badge/languages-EN%20%7C%20RU%20%7C%20KZ-0b8fd6" alt="EN, RU, KZ">
  <img src="https://img.shields.io/badge/Node.js-20-339933?logo=node.js&logoColor=white" alt="Node.js 20">
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white" alt="PostgreSQL 16">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0d3a6e" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://Yernazar-KBTU.github.io/VoroniX/"><b>Live demo</b></a> ·
  <a href="docs/project.md"><b>Project documents</b></a> ·
  <a href="docs/setup.md"><b>Setup</b></a> ·
  <a href="AI_USAGE.md"><b>AI usage</b></a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.kk.md">Қазақша</a>
</p>

# VoroniX

| | |
|---|---|
| **Lecture time** | Friday, 9:00 to 12:00 |
| **Group** | INFT3107 Basics of Information Systems |
| **Team number** | 1 (topic: CRM for Small Business) |
| **Project name** | VoroniX: AI CRM for appointment businesses |
| **Course** | Basics of Information Systems, Fall 2026, End-term |

| Student ID | GitHub | My contribution |
|---|---|---|
| 24B031629 | [@Yernazar-KBTU](https://github.com/Yernazar-KBTU) | Development lead: backend API, AI administrator and its 7 CRM tools, web CRM, accounts and sign-in, schema per business, data import, Team and roles admin panel, VoroniX AI integration |
| 24B031683 | [@kamilabalabatyr](https://github.com/kamilabalabatyr) | Database and AI data: the data server `apps/data-server` (AI memory in the CRM's PostgreSQL), one client across many messengers, CRM cancellations reaching the AI |
| 24B032088 | [@alussena](https://github.com/alussena) | Security of data and payments: roles (RBAC), refund workflow, idempotency keys, signed payment webhook, audit log and paid-payment guard |
| 24B031610 | [@Inzhu1](https://github.com/Inzhu1) | Integrations: Meta WhatsApp webhook with signature check, WhatsApp replies through the Cloud API, spam funnel stage, hand-over rules, rating after a visit |
| 24B030282 | [@AskarovaAkbota](https://github.com/AskarovaAkbota) | System design: ERD v2 and demo logic map (`docs/`), the Meta bridge for WhatsApp and Instagram (`apps/meta-bridge`) with media processing |
| 24B031931 | [@nanimopopo](https://github.com/nanimopopo) | Security, localization and AI: encryption and rotation of integration keys, email verification at sign-up, interface localization, Gemini as an AI engine |

Each line links to commits made from that member's own account: [contributors](https://github.com/Yernazar-KBTU/VoroniX/graphs/contributors).

## Contents

[What the system does](#what-the-system-does) · [How to run it](#how-to-run-it) · [Demo components](#demo-components) · [Screens](#screens) · [Architecture](#architecture) · [Database](#database) · [Tests](#tests) · [Project structure](#project-structure) · [More documentation](#more-documentation)

## What the system does

**VoroniX is an AI CRM for salons, barbershops, clinics, studios and any business that works by appointment.** Clients write in **Telegram, WhatsApp or Instagram**. The AI administrator answers **only from the CRM database** (real services, real prices, real free time), books the visit, sends a prepayment link and moves the deal through the sales funnel. Complaints go to a person. The staff work in one web CRM: chats, sales funnel, calendar, clients, services, staff, payments, AI knowledge base, analytics, integrations and the Team and roles admin panel. Many businesses share one server, and each one has its own separate data, time zone and currency.

Project documents (aim, objectives, competitors, SWOT, use-case and ER diagrams): **[docs/project.md](docs/project.md)** · AI use: **[AI_USAGE.md](AI_USAGE.md)**

| Feature | What it gives the business |
|---|---|
| **AI administrator** | Answers in Telegram, WhatsApp and Instagram only from the CRM database, through 7 CRM tools and never raw SQL. Books visits, takes prepayments, hands complaints to a person. |
| **Booking without mistakes** | The database itself blocks double booking and visits with a master who does not do that service. |
| **One CRM for the team** | Chats, sales funnel, calendar, clients, services, staff, payments, analytics, all live over SSE. |
| **Roles and admin panel** | Owner, administrator, accountant and master, each sees only what the role allows. Every change goes to the audit log. |
| **Three languages** | The whole interface and the AI replies in English, Russian and Kazakh. |
| **Separate data per business** | Each business gets its own PostgreSQL schema, time zone and currency. |

<p align="center"><img src="docs/demo-ai-chat.webp" alt="A client asks in Telegram, the AI reads prices and free times from the CRM database, answers, books the visit and creates the client card" width="100%"></p>

<details>
<summary><b>Real screen recording</b> of the same flow in the CRM</summary>
<p align="center"><img src="docs/demo-real-recording.gif" alt="Real recording of the CRM: a client writes, the AI answers from the database and books the visit" width="100%"></p>
</details>

## How to run it

You need **Node.js 20+** and **PostgreSQL 16** (or Docker).

```bash
git clone https://github.com/Yernazar-KBTU/VoroniX.git && cd VoroniX
cp .env.example .env              # only DATABASE_URL is required; demo values work locally
npm install
npm run db:migrate                # shared tables + one schema per business
npm run db:seed                   # demo barbershop from seed/barberista.json
npm run build && npm start        # http://localhost:3000/app
```

With Docker instead: `docker compose up --build`, then `docker compose exec app node apps/api/dist/db/seed.js`.

**Demo logins** (demo values from `seed/`, not real passwords; all use the password `demo-password`):

| Role | Email | Sees |
|---|---|---|
| Owner (admin panel) | `demo@voronix.dev` | everything, including **Team and roles**, Integrations and the SQL console |
| Administrator (user) | `admin@voronix.dev` | chats, calendar, clients, services, payments, AI knowledge base |
| Accountant | `accountant@voronix.dev` | payments, refunds, reports |
| Master | `master@voronix.dev` | own visits (barber MS-01) |

New people are added by the owner in **Team and roles** and get an email link to set their own password (without SMTP the email is printed in the server log).

Tests: `npm test` (needs PostgreSQL; uses the database `crm_test`). No server at all: the [GitHub Pages demo](https://Yernazar-KBTU.github.io/VoroniX/) runs the CRM in the browser with any email and password.

One-click deploy of the full system: [Deploy to Render](https://render.com/deploy?repo=https://github.com/Yernazar-KBTU/VoroniX) (free plan sleeps after 15 minutes without visitors, [render.com/docs/free](https://render.com/docs/free)).

## Demo components

| Component | Status | What is done | Code |
|---|---|---|---|
| **5 or more functions** | Works | 1. AI answers and books in chats · 2. calendar: click a free time to book, click a visit to change it · 3. sales funnel with drag and drop · 4. clients, services and staff · 5. payments with prepayment links and refunds · 6. AI knowledge base and "Teach the AI" · 7. import from Excel, CSV, Word · 8. analytics (no-shows, revenue, AI reply time) · 9. visit reminders | [`apps/api/src/routes`](apps/api/src/routes), [`apps/web/src/pages`](apps/web/src/pages) |
| **Multi-language** | Works | Whole interface in English, Russian and Kazakh (switch in the top bar, saved per browser); the AI also answers clients in Kazakh, Russian and English | [`apps/web/src/i18n.js`](apps/web/src/i18n.js) |
| **Search** | Works | Search box in the top bar finds clients by name, phone or ID and opens the filtered client list | [`apps/web/src/ui.js`](apps/web/src/ui.js), [`apps/web/src/pages/lists.js`](apps/web/src/pages/lists.js) |
| **Admin panel** | Works | **Team and roles** (owner only): add people with a role (owner, admin, accountant, master), change roles, remove access; checked on the server (`users:manage`) and written to the audit log. Plus Business setup, Integrations and the read-only SQL console | [`apps/web/src/pages/team.js`](apps/web/src/pages/team.js), [`apps/api/src/auth/team.ts`](apps/api/src/auth/team.ts), [`team.test.ts`](apps/api/test/integration/team.test.ts) |

| | |
|---|---|
| ![Chats: the AI books and takes a prepayment](docs/screenshots/chats.jpg) | ![Team and roles admin panel](docs/screenshots/admin-team-roles.jpg) |
| ![Search](docs/screenshots/search.jpg) | ![Interface in Russian](docs/screenshots/language-russian.jpg) |
| ![Interface in Kazakh: Team and roles](docs/screenshots/language-kazakh.jpg) | ![Admin panel: add a person with a role](docs/screenshots/admin-add-person.jpg) |

## Screens

| | |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.jpg) | ![Calendar](docs/screenshots/calendar.jpg) |
| ![Sales funnel](docs/screenshots/sales-funnel.jpg) | ![Analytics](docs/screenshots/analytics.jpg) |
| ![AI knowledge base](docs/screenshots/ai-knowledge-base.jpg) | ![Integrations](docs/screenshots/integrations.jpg) |

## Architecture

![Architecture](docs/diagrams/architecture.png)

```
apps/
  api/src/
    ai/              AI runner, Claude and Gemini tool loops, offline rule engine, the 7 CRM tools
    ai-data/         AI memory served from the CRM's own database (/ai-data)
    auth/            accounts, sessions, password reset, Google sign-in, roles, Team and roles
    channels/        Telegram adapter, WhatsApp and Instagram webhooks
    db/              pool (one schema per request), migrations runner, demo seed, reset
    domain/          pure logic: free slots, prepayment rule, types
    integrations/    Integrations page: catalogue, connect, test, key encryption
    realtime/        live updates over SSE
    repositories/    SQL per table
    routes/          HTTP + zod validation
    services/        booking, conversation and reminder workflows (transactions)
    tenancy/         which business a request belongs to
  api/test/          unit tests (no database) and integration tests on a real PostgreSQL
  web/               landing (index.html), the CRM (app.html, src/pages), i18n, browser demo
  voronix-ai/        our own intent model and its API
  meta-bridge/       WhatsApp and Instagram bridge
  data-server/       AI data server
db/migrations/       core/ shared tables (schema public), tenant/ CRM tables of every business
seed/                demo data
tests/load/          autocannon load test
docs/                project documents, diagrams, screenshots, architecture, database, testing
```

More: [architecture](docs/architecture.md) · [database](docs/database.md) · [testing](docs/testing.md)

## Database

![ER diagram](docs/diagrams/er-diagram.png)

The 11 core tables with primary and foreign keys, read from the real migrations. The older full ERD is kept at [docs/images/erd.png](docs/images/erd.png).

Rules the database enforces itself, so neither the AI nor a person can break them:

- **No double booking**: `EXCLUDE USING gist (master_id WITH =, tsrange(start_at, end_at) WITH &&)`.
- **Only qualified masters**: composite FK `(master_id, service_code) → master_services`.
- **Valid values**: CHECK on codes, prices, durations, statuses and funnel stages. A paid payment must have `paid_at`.
- **One business per query**: every connection runs with `search_path` set to that business's schema; without a business only `public` is visible and CRM queries fail.
- **Reports are read-only**: the SQL console runs as `crm_readonly` in a `READ ONLY` transaction with a 3 s timeout, one statement at a time.

## Tests

```bash
npm test                 # 353 tests (needs PostgreSQL; uses the database crm_test)
npm run db:seed && npm start & npm run test:load
```

| Package | What it checks | Tests | Result |
|---|---|---|---|
| `apps/api` | unit tests (free slots, prepayment rule, message understanding, roles, payment signatures, spam, WhatsApp sending, key encryption) and integration tests on PostgreSQL 16 (database rules, REST API, accounts, separate businesses, AI chat funnel, integrations, reminders, import, Team and roles) | 294 | passed |
| `apps/web` | import readers and parsers | 22 | passed |
| `apps/voronix-ai` | intent model and its API | 37 | passed |

The same tests run in GitHub Actions on every pull request.

Load test (single Node process, laptop-class container, 50 connections, 0 errors; it signs in as the demo owner first):

| Endpoint | req/s | p50 | p99 |
|---|---|---|---|
| `GET /api/services` | 1 337 | 35 ms | 63 ms |
| `GET /api/appointments/free-slots` | 916 | 52 ms | 82 ms |
| `GET /api/analytics/no-shows` | 1 167 | 41 ms | 69 ms |
| `POST /api/channels/:business/whatsapp/inbound` | 265 | 72 ms | 119 ms |

## Project structure

| Path | What it is |
|---|---|
| `apps/api/src/` | **Backend source** (Express 5, TypeScript): routes, auth and roles, services, AI engine, repositories |
| `apps/web/src/` | **Frontend source** (Vite, ES modules): the CRM pages, i18n, browser demo |
| `apps/voronix-ai/src/` | Our own intent model VoroniX AI |
| `apps/meta-bridge/src/` | WhatsApp and Instagram bridge (Akbota) |
| `apps/data-server/src/` | AI data server (Kamila) |
| `db/migrations/` | SQL migrations: `core/` shared tables, `tenant/` tables of every business |
| `seed/` | Demo data (`barberista.json`) |
| `docs/` | Project documents, diagrams, screenshots, architecture, database, testing |
| `.env.example` | Every setting with empty or demo values; the real `.env` is in `.gitignore` |
| `AI_USAGE.md` | Which AI tools we used and how we checked them |

The code of each app lives in its own `src/` folder, because the project is an npm workspace with several services.

## More documentation

| Document | What is inside |
|---|---|
| [docs/project.md](docs/project.md) | Problem, aim, objectives, competitors, SWOT, use-case and ER diagrams, requirements |
| [docs/setup.md](docs/setup.md) | Development mode, every setting, encryption key rotation, running on one Mac, accounts, integrations, import formats, VoroniX AI |
| [docs/architecture.md](docs/architecture.md) · [docs/database.md](docs/database.md) · [docs/testing.md](docs/testing.md) | How the system is built, the data model and the test report |
| [docs/security-architecture.md](docs/security-architecture.md) | Security design |
| [docs/team.md](docs/team.md) · [docs/scrum.md](docs/scrum.md) | Who owns which part, how we worked |
| [AI_USAGE.md](AI_USAGE.md) | Which AI tools we used and how we checked them |
| [seed/README.md](seed/README.md) | Demo data and demo logins |
| [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | How to contribute, how to report a security problem, how we treat each other |

## License

[MIT](LICENSE)
