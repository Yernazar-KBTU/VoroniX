# Setup and configuration

Everything a developer or a host needs beyond the short start in the [README](../README.md). All paths are relative to the repository root.

## Development mode

The steps in [How to run it](../README.md#how-to-run-it) start the built app. While you change the code, run the API and the web app with live reload instead:

```bash
npm run dev                      # API :3000, web :5173 (open http://localhost:5173/app)
```

A copy of the site that runs without a server (for static hosting or a quick look): `npm run build:demo -w apps/web` writes it to `apps/web/dist-demo`. It answers the CRM's requests from `apps/web/src/demo/demo-data.json`; refresh that file from a running server with `node apps/web/scripts/capture-demo-data.mjs`. In this copy any email and password sign in, changes stay in the browser tab, and Claude is off.

A database from before accounts (tables directly in `public`) is not migrated in place: `npm run db:migrate` stops and asks for `npm run db:reset`, which deletes all data and builds the new layout. `db:reset` refuses to run with `NODE_ENV=production`.


## Settings

| Variable | What it is for |
|---|---|
| `DATABASE_URL` | PostgreSQL connection (the only required one) |
| `INTEGRATION_ENCRYPTION_KEY` | 32 random bytes encoded as 64 hex characters (`openssl rand -hex 32`), or any random string of at least 32 characters, such as a value the host generates (it is turned into a key with SHA-256). Keep it stable and backed up separately from PostgreSQL; losing it makes saved integration credentials unreadable |
| `INTEGRATION_ENCRYPTION_KEYS`, `INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID` | Optional keyring used for encryption-key rotation. Keep old and new keys configured until the rotation command completes |
| `APP_URL` | Public address of the app, used in email links and the Google redirect. On Render it defaults to the service's onrender.com address (`RENDER_EXTERNAL_URL`) |
| `ANTHROPIC_API_KEY` | Claude writes the replies for every business that has not connected its own key. Without it the built-in rule engine answers, with the same tools and data |
| `VORONIX_AI_URL`, `VORONIX_AI_KEY` | Address (and optional key) of [VoroniX AI](../apps/voronix-ai/README.md), our own intent model (not to be confused with VoroniX.ai in the row below). The built-in agent asks it what each client message means; without it, or when it does not answer within `VORONIX_AI_TIMEOUT_MS` (2500 ms), the rules decide alone |
| `VORONIX_DATA_URL` | Where VoroniX AI keeps its memory. Default: this app itself at `/ai-data`, in this database. When the AI does not answer, the chat goes to a person and the CRM shows "VoroniX AI is down" |
| `VORONIX_AI_PUBLIC_URL`, `VORONIX_DATA_PUBLIC_URL` | Addresses the browser uses to open the live AI page from the AI chip |
| `VORONIXAI_URL`, `VORONIXAI_KEY`, `VORONIXAI_TIMEOUT_MS` | A different service from the intent model above, despite the similar name: [VoroniX.ai](https://github.com/Yernazar-KBTU/VoroniX.ai), the AI sales and support agent (guard, personal-data masking, model router). Set its address and its `VORONIX_CRM_KEY` (16 characters or more) here, and a business can choose "VoroniX.ai" as its AI engine in Business setup; until both are set the option stays disabled. When both are set, the CRM also reports every sign-up, sign-in and change (bookings, payments, clients, settings) to VoroniX.ai's console, without passwords or message texts. `VORONIXAI_TIMEOUT_MS` (default 120000) limits one turn |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`, `MAIL_FROM` | Required for sign-up verification emails. Use the host, port and credentials from your SMTP provider. |
| `RESEND_API_KEY` | Optional fallback for password reset emails when SMTP is not configured. |
| `SUPPORT_EMAIL` | “Help” on the sign-in page and “Contact” on the public pages; hidden when empty |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | “Continue with Google” |
| `SQL_CONSOLE` | `on` shows the Database page with the read-only SQL console. Default: on outside production, off in production |
| `ALLOW_DEMO_RESET` | Lets a business load the demo barbershop. Default: on outside production, off in production |
| `CHANNEL_WEBHOOK_SECRET` | Optional secret that every business's inbound webhook accepts, for a gateway the platform runs itself |

Empty values (`SUPPORT_EMAIL=`) count as not set.

## Rotating integration encryption keys

First deploy a version that supports the keyring while keeping the existing single-key setting unchanged; it continues writing `v1` records until the keyring is enabled. Then generate a new key, configure a JSON keyring containing the old key under `default` and the new key under a fresh ID, and set `INTEGRATION_ENCRYPTION_ACTIVE_KEY_ID` to that new ID. Restart the app so new secrets use the new key, then run `npm run keys:rotate --workspace @crm/api` (or `docker compose exec app node apps/api/dist/integrations/rotate-encryption-key.js`). The command processes every business schema, reports counts only, and can safely be rerun if interrupted. Keep both keys until it exits successfully and you have verified the integrations; then remove the old key and the legacy `INTEGRATION_ENCRYPTION_KEY` setting. Do not roll back to an application version that cannot read `v2` secrets after rotation has started.

## On one computer (CRM + VoroniX AI + data server)

Everything runs in the background on one Mac, with no browser tab and no Docker:

1. Install Node.js (LTS, nodejs.org) and PostgreSQL (Postgres.app). Only their programs are used; the script makes its own database on port 5433.
2. In Terminal: `curl -fsSL https://raw.githubusercontent.com/Yernazar-KBTU/VoroniX/main/scripts/mac/install.sh | bash`
3. Open http://localhost:3000, create an account, then Integrations, Telegram: paste the bot token.
4. Click the AI chip at the top of the CRM to watch VoroniX AI work live (http://localhost:4000/live).

The script ([scripts/mac/install.sh](../scripts/mac/install.sh)) downloads and builds the CRM and VoroniX AI from GitHub, and macOS (launchd) starts them at every login. Run the same command again to update; add `-s -- --remove` after `bash` to stop and remove them (the data stays in `~/.voronix/pgdata`). Logs: `~/Library/Logs/VoroniX`. `docker-compose.yml` does the same with Docker.

Clients' messages go from Telegram to the CRM and on to VoroniX AI. Its memory (clients, bookings, lessons, model versions) is kept in the CRM's own database, which the CRM serves to the AI and its live page at `/ai-data` (code from the [VoroniX data server](https://github.com/kamilabalabatyr/voronix-data-server)), and its bookings appear in the CRM calendar. Business setup chooses who answers the chats: VoroniX AI or Claude (Claude needs an Anthropic key on the Integrations page).

## Accounts and businesses

- **Sign up** creates a business and its owner after email verification. The business gets its own PostgreSQL schema `t_<id>` with every CRM table, so its clients, chats, bookings and numbering (`CL-0001`, `AP-1001`) are its own. The shared tables in `public` include `businesses`, `users`, `sessions`, pending sign-ups and password resets.
- **Email verification**: sign-up requires SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`, `MAIL_FROM`). VoroniX creates the workspace only after the owner opens the single-use email link (valid for 24 hours). For Docker Compose, set the SMTP values in `.env` and restart the app.
- **Time zone and currency** are chosen at sign-up. “Today”, the calendar, reminders, the calendar feed and every price follow the business, not the server.
- **Sign in** with email and password (scrypt hash, HttpOnly cookie, 30 days with “Keep me signed in”, 10 failed attempts per 15 minutes).
- **Forgot password?** emails a link that works once and for one hour. Mail uses SMTP when configured, then [Resend](https://resend.com) if `RESEND_API_KEY` is set; otherwise it is written to the server log.
- **Continue with Google** appears when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. Authorized redirect URI in Google Cloud: `<APP_URL>/api/auth/google/callback`.
- **Getting started**: a new business sees a six-step checklist on the dashboard: describe the business, add services, add the team, teach the AI, connect a messenger, try a test chat.
- **Webhooks carry the business id**: `POST /api/channels/<business id>/<messenger>/inbound` with the header `x-channel-secret`, and the calendar feed `GET /api/integrations/<business id>/calendar.ics?token=…`. The Integrations page shows both addresses.

## Integrations

![Integrations page](screenshots/integrations.jpg)

The **Integrations** page connects a business to outside services. Tokens are checked against the real service, stored in the business's `integrations` table, never sent back in full and hidden from the read-only SQL console.

| Service | What it does | How |
|---|---|---|
| Telegram | The AI answers clients in your bot | Paste the @BotFather token; the bot starts at once |
| Gemini AI | Gemini writes the replies | Paste a Google AI Studio key; a live test prompt is sent on connect |
| Claude AI | Claude writes the replies | Included when the server has `ANTHROPIC_API_KEY`; a business can paste its own Anthropic key instead |
| WhatsApp, Instagram | Messages land in Chats | Ready webhook address with its own `x-channel-secret` for Meta, 360dialog, Wazzup, Make or n8n |
| Google Calendar | Every visit in the team's calendars | Private iCal address, add it in Google or Apple Calendar |
| Webhook | New bookings and payments go to Make, Zapier, n8n, 1C, Google Sheets | Paste a URL; a test event is sent on connect |
| Kaspi Pay | Prepayment buttons lead to Kaspi QR | Offered to businesses in tenge. Merchant ID and key are stored; buttons stay in test mode until the contract is active |

## Import

The Import button on the Services, Staff, Clients and AI knowledge pages (and on the getting-started card) takes files or pasted text:

| Format | Read by |
|---|---|
| Excel `.xlsx` (every visible sheet), CSV and TSV in any delimiter and encoding (UTF-8, UTF-16, Windows-1251), tables copied from Excel, Google Sheets or Word, Markdown tables | the browser |
| Word `.docx` (paragraphs and tables), text, Markdown, JSON, HTML | the browser |
| PDF and photos (JPEG, PNG, WebP, HEIC from an iPhone) | Claude, when the business has it on |
| `.xls`, `.doc`, `.odt`, `.ods`, Numbers, Pages | not read: the window asks to save the file as `.xlsx`, `.docx` or PDF |

Columns are found by their headers in English, Russian or Kazakh (Name, Price, Duration, Days, Hours, Phone; Услуга, Цена, Длительность, Дни, Часы, Телефон), or by what the cells hold when there is no header. A schedule may have one column per weekday. Free text gives business settings (name, address, hours, phone, slogan, prepayment), price-list lines such as `Haircut, 45 min, $40` or `Стрижка ........ 5 000 ₸`, staff lines and knowledge entries. Staff services are matched by meaning, so `мужская стрижка` finds `Men's haircut`. Importing the same file again updates services and staff by name and skips clients whose phone is already known.

## Pages

| Address | What it is |
|---|---|
| `/` | The landing page |
| `/app` | The CRM: sign in, sign up, “Forgot password?”, then the workspace |
| `/privacy`, `/terms` | Privacy Policy and Terms of Service |

The landing page is at `/` (`apps/web/index.html`, styles and script in `apps/web/src/site/`), the CRM at `/app`, and the Privacy Policy and Terms of Service at `/privacy` and `/terms`.

## VoroniX AI (our own model)

[`apps/voronix-ai`](../apps/voronix-ai/README.md) is a separate web service with its own API and home page. It was trained by the team on 638 client phrases in Russian, Kazakh and English and tells the CRM what a client wants (book, price, cancel, complaint, address, hours, agree, thanks, greeting). The built-in AI administrator uses it and now answers in Kazakh too. Run it with `npm run dev:ai` (port 4000) and set `VORONIX_AI_URL=http://localhost:4000`; retrain and re-measure with `npm run train`.

