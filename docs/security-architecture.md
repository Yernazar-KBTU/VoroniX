# VoroniX: database security architecture

Owner: Alua Ussenbayeva (architecture & security, database Scrum master)

## 1. Defence in depth: the path of one client message

```
Client (Telegram / WhatsApp / Instagram)
   |  1. webhook secret: a request without the secret is refused
   v
API (Node.js + TypeScript)
   |  2. validation of input (dates, ids), error mapping (lib/errors.ts)
   v
AI administrator
   |  3. 8 fixed tools, never SQL; same booking service as the admin screen
   v
PostgreSQL
   |  4. roles: crm_readonly (no master_accounts, integrations, audit_log)
   |  5. constraints: PK, FK, NOT NULL, CHECK, EXCLUDE, triggers
   |  6. audit_log: every change of clients, appointments, payments
   v
Backup / secrets
      7. integration tokens encrypted by the app, keys rotated (Amirkhan)
```

If one layer fails, the next one still protects the data. This is the main
architecture idea: security is not one wall but seven.

## 2. Threats and controls

| # | Threat | Control | Where | Status |
|---|--------|---------|-------|--------|
| T1 | Someone edits a payment after it is Paid | trigger `payments_protect_paid` | tenant/008_security_audit.sql | done |
| T2 | Nobody knows who changed a visit or a payment | `audit_log` + triggers | tenant/008_security_audit.sql | done |
| T3 | An insider deletes the audit trail | append-only trigger, no access for report role | tenant/008_security_audit.sql | done |
| T4 | A report user changes or reads secrets | role `crm_readonly`, READ ONLY transaction, 3 s timeout | Task 9 | done |
| T5 | The AI is tricked into showing other clients' data | AI uses fixed tools, not SQL | Task 9 | done |
| T6 | Garbage phone numbers break matching of clients | `clients_phone_format` CHECK | tenant/008_security_audit.sql | done |
| T7 | Tokens read from a database backup | application-level encryption with key rotation (INTEGRATION_ENCRYPTION_KEYS) | Amirkhan | done (his part) |
| T8 | Secrets or IDE files committed to the public repository | `.gitignore`, secret scan of history | repo | to do |
| T9 | One shared login for all barbers | separate login per barber, least privilege | next sprint | planned |
| T10 | Report role reads audit_log (phones of clients) through the blanket `GRANT SELECT ON ALL TABLES` | `audit_log` added to the REVOKE list in `migrate.ts`; test T6 in security_check.sql | migrate.ts, security_check.sql | done (found by T6) |
| T11 | SQL console or demo reset left on in production | `SQL_CONSOLE` and `ALLOW_DEMO_RESET` are off by default in production | .env.example | done (configuration) |

## 3. Decisions and why

- **master_accounts and integrations are not audited.** The audit row would copy
  `password_hash` and tokens into another table and create a second secret store.
- **One audit_log per business schema.** The migration runs in every `t_<id>` schema,
  so audit rows of one business can never mix with another business (ADR-7).
- **Phone is optional, but its format is checked.** Instagram gives no phone, so
  NOT NULL would block real clients; a format rule still stops garbage.
- **Paid payments are refunded, not deleted.** Money history must stay complete.

## 4. How to verify

```
psql "$DATABASE_URL" -f db/checks/security_check.sql
```

Six tests print OK/FAIL; the script ends with ROLLBACK, demo data stays unchanged.

## 5. Roles (RBAC)

Roles live in `public.users.role`; the rules are in `apps/api/src/auth/rbac-policy.ts`
and are enforced on every API route by `requirePermission(...)`. Every refusal is logged.

| Action | owner | admin | accountant | master |
|--------|:-----:|:-----:|:----------:|:------:|
| Settings, integrations, SQL console | yes | no | no | no |
| Clients | yes | yes | no | no |
| Visits | all | all | no | only own (users.master_id) |
| Take a payment | yes | yes | no | no |
| Read payments, reports | yes | yes | yes | no |
| Refund | yes | no | yes | no |

The old role `staff` keeps the administrator rights. Authentication stays in one place
(`requireAuth`); role checks only judge users that are already signed in.

## 6. Payment security

| # | Threat | Control | Where |
|---|--------|---------|-------|
| T12 | Refund of more money than was paid, or two refunds at the same moment | `payment_refunds`: trigger locks the payment row (`FOR UPDATE`) and checks the sum | tenant/009 |
| T13 | Someone sets a payment to Refunded by hand, or brings a Refunded one back | `payments_protect_paid()` v2: only refund records can make it Refunded; Refunded is final | tenant/009 |
| T14 | A double click or a network retry pays twice | `Idempotency-Key` header, table `payment_requests`; the same key with another body gives 422 | booking.service.ts |
| T15 | A fake "payment successful" request | HMAC-SHA256 over `timestamp.body`, 5-minute window, unique `event_id`, amount compared with our record, previous secret accepted during rotation | payment-webhook.routes.ts, payment-signature.ts |
| T16 | Card data in our database | not stored at all: only method name and amount | payments table |

### The bank side of the webhook

- `scripts/bank-simulator.mjs` plays the bank: it signs the exact bytes of the body and sends
  10 scenarios (no signature, wrong secret, body changed after signing, 10-minute-old request,
  wrong amount, unknown payment, ignored event type, real payment, the same event again, a new
  event for an already paid payment) and prints PASS/FAIL. With `--previous-secret` it also checks rotation.
- `PAYMENT_WEBHOOK_SCHEME` chooses how the bank sends the signature: `voronix` (two headers) or
  `stripe` (one `stripe-signature: t=...,v1=...` header, several `v1` allowed). A real bank with
  another format gets one more branch in `readSignatureHeaders`; the checking does not change.
- Secret rotation: set the new secret as `PAYMENT_WEBHOOK_SECRET` and keep the old one as
  `PAYMENT_WEBHOOK_SECRET_PREVIOUS` until the bank has switched; then remove it.

Not done yet: the signature format and field names of the REAL bank (they come from the bank's
documentation and a merchant contract, not from us), a per-business secret instead of one
`PAYMENT_WEBHOOK_SECRET`, and the web page sending `Idempotency-Key` (`crypto.randomUUID()` once
per button press).
