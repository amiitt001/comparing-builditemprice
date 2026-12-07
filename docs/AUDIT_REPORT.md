# BuildPrice — Complete Functionality Audit & Final QA Report

**Date:** 28 Nov 2026 · **Scope:** full frontend, backend, database schema, auth/roles, OTP, all three role portals, security, browser behaviour, tests and production build.

**Headline result:** the application is functionally sound in an isolated environment — **74/74 API integration tests** and **21/21 headless-browser checks** pass, and the production build succeeds. Seven genuine bugs were found and fixed. The **live Supabase database cannot be reached** (`ENOTFOUND postgres.ccimiwgohshkxxzhllea`), so live data/constraints and real Twilio/Google integrations remain **NEEDS MANUAL VERIFICATION**. No production data was reset, truncated, deleted or modified; no credentials were exposed; nothing was committed or pushed.

> **Phase 1 remediation note (5 Dec 2026):** this document is the pre-remediation audit baseline. The working tree now addresses S1 (demo seeding/admin bootstrap), S2 (JWT secret), S3 (cookie-only session responses), D1 (verified PostgreSQL TLS) and L10/L12 (error disclosure). Current verification is **89/89 API tests**, **24/24 browser checks** and a passing production build. A later diagnostic command inadvertently displayed one database credential in local tool output; rotate that credential and update `DATABASE_URL` before relying on the live database.

---

## 1. Features Fully Working — PASS

| Area | Verified behaviour |
|---|---|
| **Auth (email/password)** | Registration with password rules, login, logout, bcrypt hashing, invalid/tampered/expired JWT rejection. PASS |
| **Sessions** | HttpOnly + SameSite session cookie, readable CSRF cookie, session persists across full page reload (browser-verified), `session_version` revocation on logout/password change. PASS |
| **CSRF** | Double-submit token enforced on all cookie-authenticated writes; missing/mismatched tokens rejected; bearer-token writes exempt. PASS |
| **Roles** | Contractor / supplier / admin isolation verified at API and UI level (e.g. contractor → supplier portal returns clean 403; admin → supplier portal 403). PASS |
| **Google OAuth** | Full state + PKCE flow, state-cookie validation, new-user creation, role-preserving account linking, unverified-email rejection, duplicate-login handling — **PASS with an in-process fake Google client** (real Google: NEEDS MANUAL VERIFICATION). |
| **Phone OTP** | Send/normalise, verify, wrong code, expired code, resend cooldown, invalid number, trial restriction, rate limiting, auth + CSRF required, no OTP leaked in responses — **PASS with mocked Twilio** (real SMS: NEEDS MANUAL VERIFICATION). |
| **Inquiry verification gate** | Server-authoritative `403` with `details.phone` on `POST /api/inquiries`; UI disables submission and preserves the form while verifying. Direct API bypass blocked. PASS |
| **Contractor** | Dashboard, catalogue, search, category/city/price filters, sorting, pagination, material comparison with lowest-price highlight, nearby supplier detection, Haversine distance accuracy, radius/category/material filters, bookmarks, price history, inquiry submission and status tracking. PASS |
| **Supplier** | Registration, login, studio dashboard, profile + business-location updates with coordinate confirm/clear/restore, listing CRUD, price updates, catalogue, inquiry inbox and responses. PASS |
| **Admin** | KPI overview, demand charts, user search + pagination, supplier verification queue, material CRUD (with force-delete guard), inquiry desk, price-updates feed and CSV export. PASS |
| **Frontend/UI** | All routes render, forms submit, navigation and role-specific menus work, loading/empty/error states present, inquiry gate UI, GPS-based nearby search, supplier listing editor, admin verification action, responsive mobile nav, **0 console errors and 0 failed HTTP requests** across the browser run. PASS |
| **Production build** | Vite 6.4.6, 127 modules, built in ~2.05 s. PASS |

## 2. Features Partially Working — PARTIALLY WORKING

- **Live database connectivity** — schema and CRUD are correct against isolated PGlite, but the configured Supabase project ref does not resolve; `npm run db:check` → `connection: FAILED`.
- **JWT exposure** — the session cookie is hardened and HttpOnly, but `/api/auth/login` and `/api/auth/register` also return the signed JWT in the JSON body. The SPA ignores it, but it is unnecessary XSS surface. Left unchanged to avoid breaking an existing API contract used by bearer-token clients/tests.
- **JWT secret defaults** — a missing `JWT_SECRET` only logs a production warning instead of failing startup.
- **Database TLS** — `rejectUnauthorized: false` in the pg pool; works but does not verify the server certificate.
- **Rate limiting** — `express-rate-limit` with default in-memory store; correct per process, not shared across multiple instances.
- **Input validation** — Zod validation covers auth, inquiries, supplier/admin writes and meta filters, but several other numeric query params are still coerced with `Number()` and can yield a 500 on junk input. The admin price-updates limit was the confirmed case and is fixed; other endpoints were not exhaustively hardened.
- **Supplier registration** — user + supplier rows are created in separate statements without a transaction; a mid-flow failure could leave a partial record.
- **Registration phone validation** — an invalid phone entered at signup is silently skipped rather than reported to the user.
- **`contact_phone` vs verified phone** — the gate is deliberately account-level (`phone_verified_at`), not tied to the number typed into the inquiry form. Server-authoritative and secure, but a user can submit with a different contact number. This matches the agreed design decision.
- **Inquiry creation roles** — supplier and admin accounts can also create inquiries. Not a security failure, but a role-design choice worth confirming.

## 3. Features Not Implemented — NOT IMPLEMENTED / NEEDS MANUAL VERIFICATION

- **NOT IMPLEMENTED:** automated frontend unit tests (only the new Playwright smoke suite exists), accessibility audit tooling, multi-browser matrix (only system Edge was exercised), distributed/shared rate-limit store.
- **NOT IMPLEMENTED (dead config):** `SEED_PASSWORD` is declared in `server/.env.example` and `config.js` but never used by the seeder.
- **NEEDS MANUAL VERIFICATION:** real Twilio SMS delivery, real Google OAuth tenant/consent flow, live Supabase data/constraints/indexes, deployed HTTPS cookie behaviour (`SameSite=None; Secure`), production email/domain configuration.
- No core feature from the requested checklist was absent from the code.

## 4. Bugs Identified

| # | Bug | Severity | Status |
|---|---|---|---|
| 1 | `PATCH /api/auth/me` wiped `phone` and `phone_verified_at` when a request omitted `phone` (e.g. name-only edit) | High — data loss | **FIXED** |
| 2 | `POST /api/auth/logout` was CSRF-exempt while incrementing `session_version` (revoking all sessions) | Medium — CSRF gap | **FIXED** |
| 3 | `GET /api/admin/price-updates?limit=-1` returned 500 | Medium — DoS/error | **FIXED** |
| 4 | Morgan access logs recorded Google OAuth `code` and `state` query values | Medium — secret leakage | **FIXED** |
| 5 | `/api/health` 503 response included raw DB error text | Low — info disclosure | **FIXED** |
| 6 | A failed/slow admin overview request hid **all** admin tabs, not just Overview | Medium — UI availability | **FIXED** |
| 7 | Materials "Clear all" cleared URL filters but not the shared city state, so results stayed city-filtered | Low/Medium — UX correctness | **FIXED** |
| 8 | Suspected supplier-profile coordinate wipe on city-less profile edits | — | **FALSE POSITIVE** — verified `COALESCE($13, lat)` preserves coordinates; no change made |
| 9 | Live Supabase connection failure (`ENOTFOUND …ccimiwgohshkxxzhllea…`) | Blocker for live verification | Environment/config — not a code bug |

## 5. Bugs Fixed

1. `server/src/routes/auth.js` — profile updates now use `phone = CASE WHEN $6 THEN $2 ELSE phone END` with a `phoneProvided` flag; verification resets only when the number actually changes.
2. `server/src/lib/auth.js` — removed `/api/auth/logout` from `CSRF_EXEMPT`; updated its comment.
3. `server/src/routes/admin.js` — clamps `limit` to a positive finite integer (default 50, max 200).
4. `server/src/index.js` — redacts query strings for both `/api/suppliers/nearby` and `/api/auth/google/callback`; removed `details` from the health 503 body.
5. `client/src/pages/Admin.jsx` — scoped the overview error/loading gate to the Overview tab only.
6. `client/src/pages/Materials.jsx` — `clearAll()` now also calls `setCity('')`.
7. `server/tests/smoke.mjs` — added regression tests for the partial-profile edit, logout CSRF, and invalid admin limits; updated the two logout tests for the new CSRF requirement.

**New test infrastructure (explicitly requested Playwright):** `playwright-core` dev dependency, `client/scripts/browser-smoke.mjs`, `server/scripts/browser-api.mjs` (isolated PGlite + fake Google/Twilio), and npm scripts `test:browser:api` / `test:browser`.

## 6. API Test Results

`npm test` → **74 passed, 0 failed**. In-process API over real HTTP against isolated PGlite; Google and Twilio replaced with in-process fakes. Coverage includes: health/meta; material search/filters/pagination/detail/404; supplier directory/profile; contractor sign-in and dashboard; bookmarks; inquiry validation/scoping/gate; phone helpers and E.164 normalisation; nearby coordinate/radius/distance/filter/pagination/empty-set checks; supplier coordinate management; hardened cookies and CSRF variants; JWT invalid/tampered/expired; role denial on supplier/admin portals; admin user pagination, material CRUD and force-delete guard; full Google OAuth state/PKCE/linking/error matrix; full OTP matrix (send, verify, wrong, expired, cooldown, invalid, trial, rate limit, unauthenticated, CSRF); logout CSRF and session revocation.

## 7. Browser Test Results

`node scripts/browser-smoke.mjs` (headless system Edge against Vite + isolated API) → **21 passed, 0 failed**, **0 console errors**, **0 HTTP >=400 responses**. Checks covered: landing, catalogue cards, live search filtering, Clear-all city reset, comparison page, supplier directory/profile, protected-route redirect, contractor login, session-after-reload, inquiry phone gate, bookmark toggle, UI logout, supplier studio, admin panel, admin tab switching, admin supplier verification, mocked-GPS nearby supplier search, supplier listing editor, mobile nav at 390x844 with no horizontal overflow, and no uncaught JS errors.

Two transient test-harness issues were encountered and resolved: an over-strict assertion that counted "Verify" buttons (the queue refills from 25 pending suppliers) was replaced with a by-name check, and one isolated API process was terminated externally mid-run without an application error; after restart the full browser suite passed cleanly. Neither indicated an application defect.

## 8. Database Verification Results

- **Static schema (PASS):** 8 tables (`users`, `suppliers`, `materials`, `listings`, `price_history`, `bookmarks`, `inquiries`, `comparisons`), 11 indexes, 11 foreign-key references, primary keys, unique email/catalogue constraints, role/status check constraints, location columns and `phone_verified_at`.
- **Runtime CRUD/consistency (PASS on isolated PGlite):** seeded 18 users, 72 suppliers, 33 materials, 1,050 listings, 10,500 history rows; all CRUD, FK, verification and price-history paths exercised by the 74-test suite.
- **Live Supabase (FAIL / NEEDS MANUAL VERIFICATION):** `npm run db:check` reports `connection: FAILED`. The pooler hostname resolves, but `postgres.ccimiwgohshkxxzhllea.supabase.co` does not exist in DNS. Live table inventory, constraints, indexes, phone-verification records, supplier coordinates and inquiry records could not be inspected. **No live data was touched.**

## 9. Authentication & Security Status

- **PASS:** password validation/hashing; HttpOnly, SameSite, Secure-in-production session cookie; CSRF double-submit on all cookie writes including logout; JWT verification with session-version revocation; role/permission middleware; Helmet headers; CORS origin allow-list; Zod request validation; no credentials found in client bundles or test output; OAuth codes/states and nearby coordinates redacted from logs; health endpoint no longer leaks DB errors.
- **PARTIALLY WORKING / hardening recommended:** JWT returned in JSON login/register responses; default JWT secret only warns; TLS certificate verification disabled; in-memory rate limits; some numeric query params still uncoerced.
- **NEEDS MANUAL VERIFICATION:** live Google/Twilio credentials, HTTPS cookie behaviour and production secret management.

## 10. Production Build Status

**PASS** — `npm run build`: Vite 6.4.6, 127 modules transformed, `dist/index.html` 1.79 kB, CSS 99.03 kB (gzip 18.71 kB), JS 423.88 kB (gzip 125.96 kB), built in 2.05 s. Re-run after all fixes.

## 11. Remaining Deployment Requirements

1. Correct `DATABASE_URL`/`DIRECT_URL` in `server/.env` to the real Supabase project ref, then run `npm run db:check` and `npm run db:migrate` against production.
2. Set strong production secrets: `JWT_SECRET`, Google OAuth client ID/secret/callback and `CLIENT_URL`, real Twilio Verify credentials; confirm they are absent from logs and bundles.
3. Deploy behind HTTPS so `SameSite=None; Secure` cookies work; verify CORS `CLIENT_ORIGIN` matches the deployed domain.
4. Manually smoke-test one real Google sign-in and one real Twilio OTP after configuration (no charges were incurred during this audit).
5. For multi-instance deployments, move rate limiting to a shared store and enable full TLS certificate verification (`rejectUnauthorized: true`).
6. Decide whether to remove the JWT from login/register JSON bodies, fail fast on a default JWT secret, remove the dead `SEED_PASSWORD`, and wrap supplier registration in a transaction.
7. Re-run `npm test`, `npm run test:browser` and `npm run build` in the deployment environment.

**Working tree remains uncommitted and unpushed.**
