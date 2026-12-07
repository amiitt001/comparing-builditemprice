# BuildPrice — OTP Authentication Debug & Fix Report

**Date:** 29 Nov 2026
**Scope:** frontend OTP UI, backend routes, provider integration, database state, environment/deployment config, logs, network responses.

---

## Verdict

The OTP flow was **not broken in the UI or in the Twilio SDK calls**. It was broken by configuration and policy gaps:

| # | Root cause | Evidence | Status |
| --- | --- | --- | --- |
| 1 | `dotenv/config` loaded `.env` from `process.cwd()`. The API was launched from the repo root, so `server/.env` was ignored and every Twilio value was empty. | `/api/auth/phone/status` returned `configured=false` on `http://localhost:4000` even though `server/.env` contained `AC…`, `SK…` and `VA…` credentials. Importing `config.js` from the repo root reported all four Twilio values `false`; from `server/` it reported `true`. Send/verify returned `503 Phone verification is not available…`. | **FIXED** |
| 2 | `render.yaml` declared no `TWILIO_*` variables, so a blueprint deployment could never enable phone OTP. | Blueprint `envVars` list contained only app/DB/JWT/CORS values. | **FIXED** |
| 3 | OTP policy did not match the requirement: 10 wrong attempts, 600s advertised lifetime, no local 5-minute expiry, no explicit one-time-use guard, and throttling only in process memory. | `server/src/routes/phone.js` used `OTP_MAX_VERIFY_ATTEMPTS || 10`, `expiresInSeconds: 600`, and a `Map` guard. | **FIXED** |
| 4 | The provider SMS was unbranded. | `verifications.create()` sent only `to` and `channel`. | **FIXED** |
| 5 | There is **no email OTP** in this project. It uses Twilio Verify **SMS** OTP end to end. | `PhoneVerification.jsx`, `lib/twilio.js`, `routes/phone.js` all reference SMS/`channel: 'sms'`. No SMTP/nodemailer dependency exists. | **By design — no email template added** |

No production data was reset, truncated or deleted. No credentials are printed in this report or in logs.

---

## What was changed

### Backend

- `server/src/config.js`
  - Loads `server/.env` relative to `config.js` instead of relying on the working directory. Existing process/test environment variables are never overridden.
  - Adds bounded OTP settings: `expirySeconds` (300, clamped 60–600), `resendCooldownSeconds` (30, clamped 30–60), `maxSendsPerHour` (8), `maxVerifyAttempts` (5).

- `server/src/db/schema.sql`
  - Adds `phone_otp_requests` (`id`, `user_id → users.id`, `phone`, `sent_at`, `attempts`, `verified_at`, unique `(user_id, phone)`) plus indexes, and an append-only `phone_otp_send_log` so the rolling hourly cap counts every resend rather than just distinct numbers.
  - Stores **only metadata**. The 6-digit code is generated, held and expired by Twilio Verify; no plaintext or hashed OTP ever enters BuildPrice's database, responses or logs.

- `server/src/routes/phone.js`
  - Send/resend cooldown (30s) and hourly cap are enforced in the database across both the account and destination number, so switching numbers cannot bypass them.
  - Verification is rejected locally if no code was requested, if it is older than 5 minutes, if it was already consumed, or if five incorrect attempts have already been made.
  - Only incorrect attempts increment the counter; a fresh request resets it. A successful check consumes the request before the profile write.
  - Responses now report `expiresInSeconds: 300` and no OTP/SID field. Expired provider checks get a specific message.
  - Auth + CSRF requirements and session middleware are unchanged.

- `server/src/lib/twilio.js`
  - Passes `customFriendlyName: 'BuildPrice'` so the provider-hosted SMS is branded.
  - Keeps the same API Key + Account SID authentication and safe error mapping.

- `server/scripts/db-check.mjs`, `README.md`, `server/.env.example`, `docs/DEPLOYMENT.md`
  - Document the new table, env vars and OTP checklist.

### Deployment

- `render.yaml`
  - Adds `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_VERIFY_SERVICE_SID` with `sync: false` (fill once in the Render dashboard).
  - Adds `OTP_EXPIRY_SECONDS=300` and `OTP_MAX_VERIFY_ATTEMPTS=5`.

### Frontend

No frontend change was required. `PhoneVerification.jsx` already never receives or logs the OTP, uses the server's `resendAfterSeconds`, disables resend during the cooldown, and treats server state as authoritative.

---

## Verification performed

| Check | Result |
| --- | --- |
| `npm test` (API integration, real HTTP, isolated PGlite, fake Google/Twilio) | **88 passed, 0 failed** |
| New OTP checks: 300s expiry reported, 5-attempt cap, local 5-minute expiry, consumed-code reuse rejected, cooldown across numbers, hourly cap counts resends, BuildPrice SMS branding | **PASS** |
| Existing OTP checks: E.164 normalization, no OTP in response, trial/expired/error mapping, unauthenticated + CSRF rejection, verification gate | **PASS** |
| `npm run test:browser` (headless Edge, isolated API/DB, fake providers) | **24 passed, 0 failed** |
| Browser console errors / uncaught JS errors / HTTP ≥400 responses | **0 / 0 / 0** |
| `npm run build` | **PASS** — `index-uA7Q_qGh.js` 425.68 kB, `index-Dxia4OTh.css` 99.03 kB |
| `git diff --check` | Only existing LF→CRLF warnings; no whitespace errors |
| Live local `/api/auth/phone/status` after restart from repo root | `configured=true`, `expiresInSeconds=300`, `resendAfterSeconds=30`, `maxVerifyAttempts=5` |
| Real Twilio SMS delivery | **NEEDS MANUAL VERIFICATION** — no real SMS was sent and no charges were incurred. |

### Local runtime note

After the config fix, `server/.env` is honoured from any start location. The checked-in-example-style `DATABASE_URL` in the local `server/.env` still points to an unreachable Supabase host (`postgres.ccimiwgohshkxxzhllea…`), so the local API was started with `DATABASE_URL=''` and `PGLITE_DATA_DIR='.data/otp-verify-pg'` to use the bundled PGlite engine. To use the remote database, replace `DATABASE_URL` with a reachable connection string. This is an environment issue, not an OTP code defect.

---

## Manual verification still required

1. Set the four `TWILIO_*` variables in the deployment environment.
2. Sign in on the public URL, open **Account → Phone verification**, and confirm `/api/auth/phone/status` reports `configured: true`.
3. Send one real SMS OTP to a verified Twilio number (or upgrade from trial), verify it, refresh, and confirm the badge persists.
4. Re-enter the same code and confirm it is rejected; enter five wrong codes and confirm the sixth attempt returns 429; request a new code and confirm the counter resets.

No real SMS, Google sign-in or billing action was performed during this fix.
