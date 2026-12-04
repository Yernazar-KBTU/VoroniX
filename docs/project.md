# VoroniX: project documents

Basics of Information Systems, Fall 2026, End-term. This file holds the aim, the objectives, the competitor analysis, the SWOT and the two diagrams the course asks for. Every claim about our own system points to the code or test that proves it.

## 1. Problem and users

Small businesses that work by appointment (barbershops, beauty salons, clinics, studios) get most booking requests as messages in Telegram, WhatsApp and Instagram. One administrator answers them by hand, checks a paper or Excel schedule, and often answers late or after closing time, so clients book somewhere else. Prices and free times given in chats can be wrong, the same time can be given to two clients, and the owner has no single place that shows chats, visits, payments and no-shows together.

**Users:** the owner, the front-desk administrator, the accountant and the masters (barbers, doctors, trainers) on the business side; the client who writes in a messenger on the other side.

## 2. Aim

Build a web CRM for appointment businesses in which an AI administrator answers clients in Telegram, WhatsApp and Instagram using only the data in the CRM database, books visits and takes prepayments, while the staff manage chats, calendar, clients, payments and roles in one place.

## 3. Objectives

Each objective can be checked by running the test or opening the screen named next to it.

| # | Objective | How it is checked |
|---|---|---|
| O1 | The AI answers prices and free times only from the database and refuses unknown services (BR-01: no invented prices or discounts). | `apps/api/test/integration/ai-flow.test.ts` |
| O2 | The database makes double booking impossible and allows a visit only with a master who does that service. | `EXCLUDE USING gist` and composite FK in `db/migrations/tenant/001_init.sql`; `database.test.ts` |
| O3 | A client gets an answer within 5 seconds (NFR-01). | every AI run is logged in `ai_runs` with its latency; Analytics page "AI reply time"; load test in `tests/load/run.mjs` |
| O4 | The whole interface works in English, Russian and Kazakh. | language switch in the top bar; `apps/web/src/i18n.js`; screenshots `docs/screenshots/language-*.jpg` |
| O5 | Every business sees only its own data, and every person only what their role allows (owner, admin, accountant, master), managed in an admin panel. | `tenancy.test.ts`, `team.test.ts`, `apps/api/test/unit/rbac.test.ts`; page Team and roles |

## 4. Competitor analysis

Facts below were read on the official pages on 2026-12-04. Where a page does not state something, we write "not stated".

| Competitor | What they do well | Weak points for our users | How VoroniX is different |
|---|---|---|---|
| **Bitrix24** ([plan comparison](https://www.bitrix24.com/prices/compare_cloud_plans.php)) | Very wide suite: CRM, tasks and projects, chat and video calls, drive, sites and stores, contact center with Open Channels for Facebook, Instagram, WhatsApp, Telegram, Viber and Apple Business Chat. Has a Free plan and Basic, Standard, Professional and Enterprise plans. | Made for every kind of company, so an appointment business must build its own booking flow. Its CoPilot in chat writes texts for staff; built-in AI agents for clients are partly marked "soon" on the plan page. | Built only for appointments: services, masters, working hours, free slots and prepayment rules are in the data model, and the AI books from them out of the box. |
| **Altegio** ([features](https://alteg.io/en/possibilities/)) | Strong booking system: 20 modules in one subscription (online booking, schedule, notifications, CRM, loyalty, payroll, inventory, analytics, chains). Booking from the website, app, messengers, Instagram, Facebook, Google Maps and 2GIS. 0% commission per booking. | The features page does not describe a built-in AI that answers clients; it offers to connect an outside agent (Claude, ChatGPT or your own) through MCP. Price depends on team size and licence length (exact prices not on that page). | The AI administrator is part of the product and reads the same database, so there is nothing to connect, and the owner teaches it in plain words on the AI knowledge base page. |
| **Fresha** ([pricing](https://www.fresha.com/pricing)) | Scheduling, point of sale, payments, marketplace ("25+ million customers looking to book"), no long contract. Independent plan $19.95 per month, Team plan $14.95 per bookable member per month. | Extra fees: 20% one-time commission for new marketplace clients (min $6), card fees from 2.29% + $0.20. AI Concierge is a paid add-on ($29.95 per location per month for messages), and the page does not name which messengers it answers in. | Answers in the messengers small businesses in our region already use (Telegram, WhatsApp, Instagram) and in three languages (EN, RU, KZ), with no marketplace commission. |

## 5. SWOT

| Strengths | Weaknesses |
|---|---|
| The AI answers only from the CRM database (7 CRM tools, never raw SQL), so it does not invent prices. | Young product: no paying clients yet and no store apps for iOS or Android. |
| The database itself blocks double booking and wrong master or service pairs. | WhatsApp and Instagram need a Meta Business account and our meta-bridge service set up by the business. |
| Three interface languages (EN, RU, KZ) and AI replies in Kazakh too. | Role checks are enforced on whole areas (integrations, SQL, import, team); finer checks inside clients and payments are planned (see the report, section 8). |
| Separate schema per business, roles with an admin panel, audit log, encrypted integration keys. | The free hosting plan sleeps after 15 minutes without visitors. |
| Works without paid AI: built-in rules and our own VoroniX AI model when no Claude key is set. | A small team with exams at the same time. |

| Opportunities | Threats |
|---|---|
| Many small appointment businesses still book by hand in messengers. | Large suites (Bitrix24, Altegio, Fresha) are adding AI agents of their own. |
| Telegram, WhatsApp and Instagram are already where these clients write. | Meta or Telegram can change their API rules or prices. |
| Kazakh-language support is rare among the big products. | Prices of large AI models can change. |
| The same core fits clinics, studios and schools by renaming staff and services in Business setup. | Personal data laws: client phones and chats must be protected well. |

## 6. Use-case diagram

5 human actors (Client, Owner, Administrator, Accountant, Master) and 1 system actor (VoroniX AI), 19 use cases.

![Use-case diagram](diagrams/use-case.png)

File: [`docs/diagrams/use-case.png`](diagrams/use-case.png) · vector: [`use-case.svg`](diagrams/use-case.svg)

## 7. ER diagram

11 of the 30 tables (the core CRM path), with primary and foreign keys, read from the real migrations. The older full ERD by Akbota is kept at [`docs/images/erd.png`](images/erd.png).

![ER diagram](diagrams/er-diagram.png)

File: [`docs/diagrams/er-diagram.png`](diagrams/er-diagram.png) · vector: [`er-diagram.svg`](diagrams/er-diagram.svg)

## 8. Architecture

![Architecture](diagrams/architecture.png)

File: [`docs/diagrams/architecture.png`](diagrams/architecture.png) · more detail in [architecture.md](architecture.md) and [database.md](database.md).

## 9. Requirements traceability

| Requirement | How it is met | Proof |
|---|---|---|
| FR-01 messages from three messengers | `POST /api/channels/:business/:messenger/inbound`, Telegram bot adapter | `ai-flow.test.ts`, `tenancy.test.ts` |
| FR-02 answers from the database | 7 CRM tools; the AI never runs SQL itself | `ai-flow.test.ts` |
| FR-03 booking and payment | EXCLUDE constraint, payment transaction | `database.test.ts`, `api.test.ts` |
| NFR-01 reply within 5 s | every AI run logged in `ai_runs` with latency | p95 188 ms under load (rule engine) |
| Business-specific AI | “Teach the AI”: paste promotions, rules, a slogan; the AI sorts them into knowledge entries and settings in the database and uses them in replies | `teach.test.ts`, `ai-flow.test.ts` |
| Import any data | Excel, CSV, Word, JSON, text and tables pasted from Excel or Google Sheets are read in the browser into services, staff with working days and hours, clients, business settings and knowledge for the AI; PDF files and photos are read by Claude. The owner checks a preview, and everything is saved in one transaction | `import.test.js`, `import.test.ts` |
| BR-01 no invented prices | prices come from `services`, unknown services are refused | `ai-flow.test.ts` |
| Separate data per business | one PostgreSQL schema per business, queries without a business fail | `tenancy.test.ts` |
