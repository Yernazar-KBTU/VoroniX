# Demo data (seed)

`barberista.json` is the demo barbershop **Barberista** (Almaty): 8 services, 4 barbers, 16 barber and service links, 30 client names and 6 knowledge entries for the AI. All names and phones are invented.

`npm run db:seed` (code: `apps/api/src/db/seed.ts`) reads this file, creates the demo business with its own schema and an owner you can sign in as, and generates about 300 visits from 45 days ago to 10 days ahead, payments and 4 chats from it. A fixed random seed gives the same picture every time, relative to today.

| Demo login | Email | Password |
|---|---|---|
| Owner (admin panel) | `demo@voronix.dev` | `demo-password` |
| Administrator | `admin@voronix.dev` | `demo-password` |
| Accountant | `accountant@voronix.dev` | `demo-password` |
| Master (barber MS-01) | `master@voronix.dev` | `demo-password` |

These are demo values only. Change them with `DEMO_EMAIL` and `DEMO_PASSWORD`, and never use them on a real server (`db:seed` refuses to run in production unless `ALLOW_DEMO_RESET=true`).

The browser demo on GitHub Pages uses a snapshot of the same data: `apps/web/src/demo/demo-data.json` (refresh it with `node apps/web/scripts/capture-demo-data.mjs`).
