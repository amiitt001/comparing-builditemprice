# BuildPrice

**Construction material price comparison portal for Indian builders.**

BuildPrice helps contractors, site engineers and home builders compare live material prices from
verified local suppliers, understand 10-day price trends and send structured inquiries — while
giving suppliers a catalogue workspace and admins a moderation console.

> **Status:** feature-complete capstone build. Local production build and the API smoke suite (93 checks)
> pass. One-project Vercel deployment (React SPA + Express `/api/*`) is configured; Render +
> managed PostgreSQL remains supported. Deployment details are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

---

## Contents

- [Why BuildPrice](#why-buildprice)
- [Feature highlights](#feature-highlights)
- [Pages and routes](#pages-and-routes)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Quick start](#quick-start)
- [Development accounts and the first administrator](#development-accounts-and-the-first-administrator)
- [Environment variables](#environment-variables)
- [API reference](#api-reference)
- [Database and seed data](#database-and-seed-data)
- [Testing](#testing)
- [Security](#security)
- [Deployment](#deployment)
- [Product documentation](#product-documentation)

---

## Why BuildPrice

Material prices in Indian construction move weekly and are opaque. A contractor sourcing cement,
TMT steel or river sand typically calls five suppliers and still cannot tell whether ₹420 per bag is
a good rate. BuildPrice makes the market legible:

- **One comparable price surface** across 33 materials and 9 categories in 12 cities.
- **Local relevance** — filter by city, sort by distance, and see stock status per supplier.
- **Trend context** — 70 days of price history distilled into recent vs prior movement.
- **Verified suppliers** — GSTIN, verification state, ratings and delivery radius on every profile.
- **A working supplier side** — suppliers manage listings and respond to inbound inquiries.
- **Admin control** — verify suppliers, suspend accounts and export the price book as CSV.

The project ships with a deterministic demo catalogue (72 suppliers, 1,050 listings, 10,500 price
points) so every screen is populated on first run.

## Feature highlights

### For contractors and buyers

- Search across material name, brand, category and specification with city and price filters.
- Six sort modes: popular, price low/high, name, recently updated and biggest savings.
- Material comparison view with every offer, lowest-price highlight, savings vs highest quote,
  stock status, distance and 70-day trend.
- Supplier directory with verification filter, city filter, rating/listings/nearest sorting and
  real haversine distances.
- Supplier profiles with full catalogue, price-change indicators and inquiry form.
- Personal dashboard: saved suppliers, recent comparisons and inquiry status.
- Bookmarks, inquiry threads and profile/password management.

### For suppliers

- Supplier studio with KPI cards, catalogue table and listing CRUD.
- Add a material listing, update price/stock/minimum order/delivery notes, or remove a listing.
- Respond to and close buyer inquiries.
- Editable company profile (address, phone, delivery radius, description).

### For admins

- Platform KPIs: users, suppliers, verified share, listings, inquiries and comparison volume.
- 14-day comparison activity series and recent price-update feed.
- Verify/unverify suppliers and suspend/reactivate user accounts.
- Filter the supplier and user tables by status.
- Download a CSV price-book report.

### Cross-cutting

- JWT auth via httpOnly cookie **and** `Authorization: Bearer` fallback.
- Google sign-in (OAuth 2.0 Authorization Code + PKCE, OpenID Connect) alongside email/password.
- scrypt password hashing, zod validation on every write, helmet headers and rate limiting.
- Role-based route guards on both client and server.
- Responsive layout down to small phones, including an off-canvas filter drawer.
- Keyboard skip link, focus styles, reduced-motion support and semantic landmarks.
- 33 material-specific studio images generated as local SVGs — cards, comparison hero and supplier
  catalogue tables stay visual with zero external image requests.
- Zero-install database option: PGlite (PostgreSQL compiled to WASM) persists to disk.

## Pages and routes

| Route | Page | Access |
| --- | --- | --- |
| `/` | Landing page with live market stats and featured materials | Public |
| `/materials` | Searchable, filterable material listing | Public |
| `/materials/:slug` | Price comparison: offers + trend + savings | Public |
| `/suppliers` | Supplier directory with distance sorting | Public |
| `/suppliers/:id` | Supplier profile and catalogue | Public |
| `/login` | Sign in | Public |
| `/register` | Contractor or supplier registration | Public |
| `/dashboard` | Buyer dashboard (bookmarks, comparisons, inquiries) | Contractor |
| `/inquiries` | Inquiry threads and replies | Contractor / Supplier / Admin |
| `/supplier` | Supplier studio and listing management | Supplier |
| `/admin` | Admin console and CSV export | Admin |
| `/account` | Profile and password settings | Any signed-in user |
| `*` | Not found | Public |

## Tech stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Frontend | React 18 + Vite 6 | React Router 6, hand-written CSS, no UI kit |
| Backend | Node.js 20 + Express 4 | ESM, REST/JSON |
| Validation | zod | Query, body and route-param schemas |
| Database | PostgreSQL 14+ / PGlite | One SQL dialect; automatic engine selection |
| Auth | JWT + scrypt | httpOnly cookie plus Bearer token |
| Security | helmet, cors, express-rate-limit | CSP delegated to the SPA host |
| Logging | morgan | `dev` locally, `combined` in production |
| Tests | Node test runner style smoke script | 93 end-to-end API checks |

## Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│  React SPA (Vite)                                                │
│  pages → useApi/api.js → fetch /api/*                            │
│  AuthContext · AppDataContext · responsive CSS                   │
└───────────────────────────────┬──────────────────────────────────┘
                                │ HTTPS  (cookie + Bearer)
┌───────────────────────────────▼──────────────────────────────────┐
│  Express API                                                     │
│  helmet → cors → json → cookies → attachUser → morgan → limiter  │
│  /api/auth /materials /suppliers /supplier /bookmarks            │
│  /api/inquiries /comparisons /admin /meta /dashboard             │
│  zod validation · role guards · central error handler            │
│  static client/dist + SPA fallback (single-service deployments)  │
└───────────────────────────────┬──────────────────────────────────┘
                                │ SQL
                 ┌──────────────▼──────────────┐
                 │ PostgreSQL (DATABASE_URL)   │
                 │        or PGlite (WASM)     │
                 └─────────────────────────────┘
```

In development Vite proxies `/api` to `http://localhost:4000`. In production Express serves the
built SPA from `client/dist`, so the frontend and API share one origin — no CORS configuration is
needed for same-origin browser calls (the API still validates the `Origin` header when present).

## Repository layout

```
project2/
├─ api/
│  └─ index.js                  # Vercel Serverless entry (exports the Express app)
├─ package.json                 # npm workspaces + root scripts
├─ vercel.json                  # one-project Vercel build + /api/* routing + SPA fallback
├─ .env.example                 # root template (placeholders only)
├─ README.md
├─ PRD.md
├─ render.yaml                  # optional Render blueprint (web service + Postgres)
├─ docs/
│  └─ DEPLOYMENT.md
├─ client/
│  ├─ index.html
│  ├─ vite.config.js
│  ├─ .env.example
│  ├─ scripts/
│  │  └─ generate-material-images.mjs  # generates 33 SVGs + slug lookup
│  ├─ public/
│  │  └─ materials/            # generated material product images
│  └─ src/
│     ├─ api.js                 # fetch wrapper, token store, ApiError
│     ├─ App.jsx                # routes + role guards
│     ├─ components/            # Layout, nav, cards, modal, UI primitives
│     ├─ context/               # AuthContext, AppDataContext
│     ├─ hooks/                 # useApi
│     ├─ pages/                 # 13 route components
│     ├─ lib/                   # formatting helpers + material image map
│     └─ styles/                # base.css + responsive.css
└─ server/
   ├─ package.json
   ├─ .env.example
   ├─ tests/
   │  ├─ run.mjs                # in-process test harness
   │  └─ smoke.mjs              # end-to-end API checks
   ├─ scripts/
   │  └─ db-init.mjs            # one-time production schema initialisation
   └─ src/
      ├─ app.js                 # Express app (no listen; shared with Vercel)
      ├─ index.js               # local startup: init DB, optional seed, listen
      ├─ config.js              # env parsing
      ├─ db/                    # schema.sql, seed.js, demo catalogue
      ├─ lib/                   # auth, geo, errors, validation
      ├─ middleware/            # 404 + error handler
      └─ routes/                # 10 API routers
```

## Quick start

**Prerequisites:** Node.js 20.11+ and npm 10+. No database install is required for the demo —
PGlite persists to `server/.data/pg`.

```bash
# Install the locked dependencies from the repository root.
npm ci
```

For a populated demo on a fresh checkout, copy `server/.env.example` to `server/.env`
and set `SEED_PASSWORD` to a unique password with at least eight characters, including
a letter and a number. Then seed once, before starting the API:

```bash
npm run seed
```

To start the app (also works with an empty database):

```bash
npm run dev
# Web  → http://localhost:5173
# API  → http://localhost:4000/api/health
```

Demo seeding is opt-in (`AUTO_SEED=true`) and is allowed only outside production. The development
seed creates contractor and supplier demo logins using the explicit `SEED_PASSWORD` value; it does
**not** create an administrator. Startup takes a few seconds because it writes 10,500 historical
price points.

Material product images are committed under `client/public/materials`. If you add or rename a material
in `server/src/db/data.js`, regenerate them with:

```bash
npm run images -w client
```

### Production-style single service

```bash
npm run build     # builds client/dist
npm start         # Express serves API + SPA on http://localhost:4000
```

Open `http://localhost:4000`. Deep links such as `/materials/ultratech-opc-53-grade-cement` work
because Express falls back to `index.html` for non-`/api` routes. Verify with
`curl http://localhost:4000/api/health`.

### One-project Vercel deployment (frontend + API)

This repository deploys as **one Vercel project**: Vercel builds the React/Vite app from `client/`
and runs the Express API as one Serverless Function through `api/index.js`.

- `vercel.json` sets `buildCommand` to `npm run build`, `outputDirectory` to `client/dist`, and
  `framework` to Other (`null`). `/api/*` is rewritten to `api/index.js`; every other path falls
  back to `/index.html` so React Router deep links work.
- `api/index.js` exports the app from `server/src/app.js`. It never calls `app.listen()`, and it
  never runs database migrations.
- The frontend uses same-origin `/api` because `VITE_API_URL` is empty. Do **not** set
  `VITE_API_URL` for this single-project deployment (and never put secrets in `VITE_*` variables).

Apply the schema once after the database is provisioned (additive/idempotent, does not truncate).
Run it from a shell where `DATABASE_URL` (and `DATABASE_SSL=true` for managed Postgres) points at the
production database; the script refuses to fall back to the local PGlite engine:

```bash
npm run db:init
```

Vercel project settings:

| Setting | Value |
| --- | --- |
| Framework Preset | Other |
| Root Directory | repository root |
| Install Command | `npm install` |
| Build Command | `npm run build` |
| Output Directory | `client/dist` |
| Node.js Version | 20.x |
| Function region | the region closest to your Supabase database, when possible |

Required environment variables (Project → Settings → Environment Variables; backend values only,
no `VITE_` prefix): `DATABASE_URL`, `DATABASE_SSL=true`, `JWT_SECRET` (32+ random characters),
`CLIENT_ORIGIN`, `CLIENT_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`GOOGLE_CALLBACK_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`,
`TWILIO_VERIFY_SERVICE_SID`. Optional: `DATABASE_SSL_CA`, `PG_POOL_MAX`, `JWT_EXPIRES_IN`,
`OTP_*` policy variables. Leave `AUTO_SEED` unset/false in production.

Production cookies default to `SameSite=None; Secure`, which works both same-site and cross-site
over HTTPS; `trust proxy` is enabled so secure cookies and per-IP rate limits behave correctly
behind Vercel's proxy.

Manual provider changes:

- **Google Cloud Console** → OAuth client → Authorised redirect URI: add the exact
  `https://<your-vercel-domain>/api/auth/google/callback`.
- **Twilio Console** → Verify: reuse the existing Verify Service. On a trial account, add the
  destination number as a verified recipient.

To exercise the Vercel function routing locally, link the project and run `npx vercel dev`
(Vercel CLI). `npm run dev` remains the normal local workflow.

### Using a real PostgreSQL

Set `DATABASE_URL` (and optionally `DATABASE_SSL=true`) before starting the server. The schema is
applied automatically with `CREATE TABLE IF NOT EXISTS` on boot. TLS certificate verification is
always enabled; set `DATABASE_SSL_CA` when your provider's CA is not in the host trust store. The
Supabase public root CA is committed at `server/certs/supabase-prod-ca-2021.crt`; point
`DATABASE_SSL_CA=certs/supabase-prod-ca-2021.crt` at it when needed. Works with Render, Neon,
Supabase, RDS or a local PostgreSQL 14+.

## Development accounts and the first administrator

The development seed can create contractor and supplier demo logins, but no administrator and no
password is committed to the repository. Set a unique `SEED_PASSWORD` in `server/.env` before
running `npm run seed`.

Create the first production administrator explicitly. The bootstrap command generates a random
one-time password, creates the admin, and prints the credential once:

```bash
ADMIN_EMAIL=you@example.in npm run admin:bootstrap
# Rotate an existing admin without deleting the user:
ADMIN_EMAIL=you@example.in npm run admin:bootstrap -- --reset
```

The admin cannot use the admin panel until that password is changed from **Account settings**. To
retire accounts created by the old demo seed (read-only by default):

```bash
npm run demo:retire            # report
npm run demo:retire -- --disable
```

**Never deploy with demo credentials or a shared `JWT_SECRET`.**

## Environment variables

### Server (`server/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Enables production CORS/logging behaviour |
| `PORT` | `4000` | HTTP port |
| `DATABASE_URL` | _(empty)_ | PostgreSQL connection string; **required in production**, empty uses PGlite in dev/test only |
| `DATABASE_SSL` | `true` in production | TLS for managed Postgres (certificate verification is always on) |
| `DATABASE_SSL_CA` | _(empty)_ | Optional CA PEM/path when the provider CA is not system-trusted |
| `PG_POOL_MAX` | `10` | Postgres pool size |
| `PGLITE_DATA_DIR` | `.data/pg` | PGlite persistence directory (relative to `server/`) |
| `JWT_SECRET` | _(ephemeral in dev)_ | **Required in production** — random signing key of at least 32 characters |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `JWT_ISSUER` | `buildprice` | JWT issuer claim, verified on every request |
| `COOKIE_SAME_SITE` | `none` in prod / `lax` in dev | Session/CSRF cookie SameSite policy (`none` forces Secure) |
| `COOKIE_SECURE` | `true` in production | Force the Secure cookie flag (implied by SameSite=None) |
| `COOKIE_NAME` | `bp_session` | Session cookie name |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins; `*` allows all |
| `GOOGLE_CLIENT_ID` | _(empty)_ | Google OAuth client id; empty hides Google sign-in |
| `GOOGLE_CLIENT_SECRET` | _(empty)_ | Google OAuth client secret (never logged or returned) |
| `GOOGLE_CALLBACK_URL` | _(empty)_ | Must exactly match a redirect URI on the Google client |
| `CLIENT_URL` | `CLIENT_ORIGIN` | Browser origin the API returns to after Google sign-in |
| `TWILIO_ACCOUNT_SID` | _(empty)_ | Twilio Account SID (`AC…`) for phone OTP |
| `TWILIO_API_KEY` | _(empty)_ | Twilio Standard API Key SID (`SK…`) |
| `TWILIO_API_SECRET` | _(empty)_ | Secret for that API Key (never logged or returned) |
| `TWILIO_VERIFY_SERVICE_SID` | _(empty)_ | Twilio Verify Service SID (`VA…`) |
| `OTP_EXPIRY_SECONDS` | `300` | BuildPrice-side OTP lifetime (clamped to 60–600s) |
| `OTP_RESEND_COOLDOWN_MS` | `30000` | Resend cooldown (clamped to 30–60s) |
| `OTP_MAX_SENDS_PER_HOUR` | `8` | Per-account / per-number send cap |
| `OTP_MAX_VERIFY_ATTEMPTS` | `5` | Incorrect-code cap before lockout |
| `AUTO_SEED` | `false` | Development-only demo seeding; rejected in production |
| `SEED_PASSWORD` | _(empty)_ | Required for `npm run seed`; never commit it |
| `TEST_PORT` | `4100` | Port used by `npm test` |

`server/.env` is loaded relative to `server/src/config.js`, so starting the API from the repository
root or from `server/` gives the same configuration.

### Client (`client/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | _(empty)_ | Cross-origin API base. Leave empty when Express serves the SPA |
| `VITE_PROXY_TARGET` | `http://localhost:4000` | Dev-server proxy target |

Copy the checked-in examples. The root `.env.example` documents every backend and frontend variable;
the workspace-level examples are convenient for local development:

```bash
cp server/.env.example server/.env     # PowerShell: Copy-Item
cp client/.env.example client/.env
```

## API reference

All endpoints are under `/api`. JSON bodies; errors follow `{ error: { message, details? } }`.
Auth accepts a secure httpOnly `bp_session` cookie (what the SPA uses) or `Authorization: Bearer <token>`
for API clients. A non-sensitive, JavaScript-readable `bp_auth` hint cookie tells the SPA that a session
may exist, so it only probes `/auth/me` when one plausibly does (no guaranteed 401 for guests).
Cookie sessions are CSRF-protected: fetch a token from `GET /auth/csrf` (also set as the
readable `bp_csrf` cookie at login) and echo it in the `x-csrf-token` header on any `POST`/`PATCH`/`DELETE`.
Bearer requests are exempt. Tokens embed a `session_version`; logout and password changes revoke every
outstanding token for the account.

Third-party sign-in uses the same session: the Google callback issues the ordinary `bp_session` cookie.
Start it by sending the browser to `GET /auth/google` (the SPA's "Continue with Google" button does this);
Google redirects back to `GET /auth/google/callback`, which validates `state` + PKCE, verifies the ID
token and then returns to `${CLIENT_URL}/auth/callback`. No token is ever placed in a URL.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | — | Liveness + database engine |
| `GET` | `/meta` | — | Categories, cities, platform stats |
| `GET` | `/auth/providers` | — | Which external providers are configured (`{ google }`) |
| `GET` | `/auth/google` | — | Begin Google sign-in (302 to Google) |
| `GET` | `/auth/google/callback` | — | Google redirect target; issues the session cookie |
| `POST` | `/auth/register` | — | Create contractor/supplier account |
| `POST` | `/auth/login` | — | Sign in, set cookie, return token |
| `POST` | `/auth/logout` | Optional | Revoke tokens + clear cookies |
| `GET` | `/auth/csrf` | — | Issue/return the CSRF token |
| `GET` | `/auth/me` | User | Current profile |
| `PATCH` | `/auth/me` | User | Update name/phone/city/company |
| `PATCH` | `/auth/password` | User | Change password |
| `GET` | `/auth/phone/status` | User | Phone verification state + OTP policy |
| `POST` | `/auth/phone/send-otp` | User | Send/resend a Twilio Verify SMS OTP |
| `POST` | `/auth/phone/verify-otp` | User | Check a 6-digit OTP and verify the phone |
| `GET` | `/materials` | — | Search/filter/paginate materials |
| `GET` | `/materials/:slug` | — | Offers, trend, stats for one material |
| `GET` | `/suppliers` | — | Supplier directory, filters + sort |
| `GET` | `/suppliers/:id` | Optional | Supplier profile, listings, bookmark state |
| `GET` | `/bookmarks` | User | Saved suppliers |
| `POST` | `/bookmarks/:supplierId` | User | Save a supplier |
| `DELETE` | `/bookmarks/:supplierId` | User | Remove a saved supplier |
| `POST` | `/inquiries` | Contractor | Send an inquiry |
| `GET` | `/inquiries` | User | Role-scoped inquiry threads |
| `PATCH` | `/inquiries/:id/respond` | Supplier | Reply to an inquiry |
| `PATCH` | `/inquiries/:id/close` | Owner | Close an inquiry |
| `POST` | `/comparisons` | Optional | Record a comparison event |
| `GET` | `/dashboard` | Contractor | Buyer dashboard payload |
| `GET` | `/supplier/dashboard` | Supplier | Catalogue, KPIs, inquiries |
| `GET` | `/supplier/materials` | Supplier | Materials available for listing |
| `POST` | `/supplier/listings` | Supplier | Create a listing |
| `PATCH` | `/supplier/listings/:id` | Supplier | Update price/stock/terms |
| `DELETE` | `/supplier/listings/:id` | Supplier | Remove a listing |
| `PATCH` | `/supplier/profile` | Supplier | Update company profile |
| `GET` | `/admin/overview` | Admin | KPIs, 14-day series, recent updates |
| `GET` | `/admin/users` | Admin | Paginated user list with filters |
| `PATCH` | `/admin/users/:id/status` | Admin | Suspend/reactivate |
| `GET` | `/admin/materials` | Admin | Paginated material catalogue |
| `GET` | `/admin/materials/:id` | Admin | One material with listing count |
| `POST` | `/admin/materials` | Admin | Create a material |
| `PATCH` | `/admin/materials/:id` | Admin | Update a material |
| `DELETE` | `/admin/materials/:id` | Admin | Delete (409 while in use; `?force=true` to cascade) |
| `GET` | `/admin/suppliers` | Admin | Supplier moderation list |
| `PATCH` | `/admin/suppliers/:id/verify` | Admin | Verify/unverify |
| `GET` | `/admin/price-updates` | Admin | Recent price-change feed |
| `GET` | `/admin/report.csv` | Admin | CSV price-book export |

Example:

```bash
curl "http://localhost:4000/api/materials?search=cement&city=Bengaluru&sort=price_low&limit=5"
curl "http://localhost:4000/api/suppliers?city=Bengaluru&sort=distance"
```

## Database and seed data

Ten tables: `users`, `suppliers`, `materials`, `listings`, `price_history`, `bookmarks`,
`inquiries`, `comparisons`, `phone_otp_requests` and `phone_otp_send_log`. Key relationships:

- `suppliers.user_id → users.id` (one portal account per supplier)
- `listings.supplier_id → suppliers.id`, `listings.material_id → materials.id`
- `price_history.listing_id → listings.id`
- `bookmarks(user_id, supplier_id)` composite key
- `inquiries` reference buyer, supplier and optional material
- `phone_otp_requests.user_id → users.id` (active OTP send/attempt/consumption metadata, never the code)
- `phone_otp_send_log.user_id → users.id` (append-only send history for the rolling hourly cap)

The deterministic seed (`server/src/db/seed.js`) generates:

| Entity | Count |
| --- | --- |
| Demo users | 18 |
| Suppliers | 72 (47 verified) |
| Materials | 33 across 9 categories |
| Listings | 1,050 |
| Historical price points | 10,500 (70 days) |
| Comparisons | 620 |
| Inquiries | 20 |
| Cities | 12 |

Prices are realistic Indian rates with per-city multipliers and category volatility, e.g. UltraTech
OPC 53 at ₹401–548/bag, JSW TMT at ₹54,350–77,650/ton and river sand at ₹6,650–9,950/brass.
`npm run seed` skips a database that already contains users.

## Testing

```bash
npm test              # self-contained: boots the API on :4100 against .data/test-pg
```

To run the browser suite, first stop the development servers, then run
`npm run test:browser:api` and `npm run dev -w client` in separate terminals.
Once the fixture API reports ready, run `npm run test:browser` in a third terminal.
The suite uses Chrome, Chromium or Edge. Set `BROWSER_EXECUTABLE` if the browser is
installed in a custom location.

`npm test` sets `NODE_ENV=test`, uses an isolated PGlite database and runs 93 checks over real HTTP:

- health, metadata and search pagination
- material detail: offers, single lowest flag, trend, distance
- supplier directory/profile
- login, bad-password rejection, session lookup
- bookmark add/list/remove
- inquiry creation and buyer scoping
- supplier dashboard listing update and role isolation
- admin KPIs, paginated user filters, 403 for non-admins
- registration validation and successful signup
- cookie flags, CSRF enforcement on cookie writes, Bearer exemption
- invalid, tampered and expired JWT rejection
- admin material CRUD, cascade guard, admin→supplier 403
- Google OAuth (mocked client): state + PKCE, new-user registration, existing-account
  linking, SUPPLIER/ADMIN role preservation, invalid state, invalid ID token, unverified
  email, duplicate prevention, session persistence, CSRF and logout revocation
- logout cookie clearing and server-side token revocation

The Google checks replace the Google client with an in-process fake, so no request reaches
Google. A real Google browser login must still be exercised manually (see below).

Manual QA checklist and acceptance criteria live in [`PRD.md`](PRD.md).

## Security

- **Passwords:** scrypt with per-user salt and timing-safe comparison; minimum 8 characters.
- **Sessions:** JWT signed with a strong `JWT_SECRET` (HS256, issuer-checked), 7-day expiry, stored
  in a secure HttpOnly `bp_session` cookie (`SameSite=Lax` in dev, `SameSite=None; Secure` in
  production). Login and registration do not return the JWT in JSON; the SPA never stores it in
  JS-readable storage. Bearer authentication remains accepted for already-issued API tokens.
- **Administrator bootstrap:** there is no seeded admin or default password. `npm run admin:bootstrap`
  creates an admin with a random one-time password; admin APIs stay blocked until it is changed.
- **Google sign-in:** Authorization Code flow with PKCE (S256) via the official `google-auth-library`.
  `state` and the PKCE verifier live in a short-lived, HttpOnly, signed `bp_oauth` cookie scoped to the
  callback path; the ID token's signature, issuer, audience and expiry are verified and the email must
  be Google-verified. Accounts are matched by Google `sub` (unique index) and only linked to an
  existing email when that identity is verified; new accounts default to CONTRACTOR and existing
  SUPPLIER/ADMIN roles are preserved. Google-only accounts get an unusable random password hash. The
  callback issues the standard session cookie — no token in a URL, no second auth system.
- **Revocation:** tokens carry the user's `session_version`; logout, password changes and suspension
  invalidate every outstanding token immediately (the version is checked on each request).
- **CSRF:** double-submit cookie — the readable `bp_csrf` cookie must be echoed in `x-csrf-token` for
  cookie-authenticated writes (timing-safe compare). Bearer requests are exempt; only session
  establishment (`login`, `register`, `csrf`) is exempt. Logout is protected.
- **Roles:** `requireAuth` / `requireRole` middleware; roles come only from the verified token +
  database, never the client. Supplier queries always scope to the signed-in supplier, inquiry reads
  are scoped by role, and `/api/supplier/*` is supplier-only (admins get a clean 403).
- **Validation:** zod schemas for bodies, queries and params; field-level error details; JSON body
  limit 200 KB.
- **Transport & headers:** helmet, explicit CORS allow-list with credential reflection (never `*`),
  `trust proxy`, rate limits (30 auth attempts / 15 min; 1,000 API requests / 15 min). PostgreSQL TLS
  certificate verification is always enabled; `DATABASE_SSL_CA` supplies a trusted provider CA.
- **SQL:** parameterised queries throughout; dynamic `ORDER BY` selected from a fixed map.
- **Operational:** no secrets in the repo; `.env` and PGlite data are git-ignored.

## Deployment

Two supported topologies use the same code:

1. **One Vercel project (recommended):** Vercel builds `client/dist` and deploys the Express API as a
   Serverless Function at `/api/*`. The app is one origin; see
   [One-project Vercel deployment](#one-project-vercel-deployment-frontend--api) above.
2. **One Render web service:** Express serves the built SPA and the API from one origin, backed by
   Render PostgreSQL. A `render.yaml` blueprint is included.

```bash
# With DATABASE_URL and a strong JWT_SECRET set in the server environment:
npm run build
NODE_ENV=production npm start
```

For the Vercel topology, remember to run `npm run db:init` once against the production database;
schema creation is deliberately **not** executed on function invocations.

Step-by-step instructions, environment values, free-tier caveats and troubleshooting are in
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Product documentation

- [`PRD.md`](PRD.md) — problem, personas, functional and non-functional requirements, data model,
  API map, KPIs, risks, milestones and acceptance criteria.
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — Render blueprint walkthrough, verification and
  troubleshooting.
- [`docs/DATABASE.md`](docs/DATABASE.md) — connecting a Supabase PostgreSQL database, seeding and
  verification.

## Roadmap

Near-term: supplier self-onboarding with document upload, saved search alerts, GST invoice-aware
landed-cost comparison, and Hindi/regional-language copy. Later: demand forecasting from price
history, logistics partner integration and a public price index API.

---

Built as a full-stack capstone project. Demo data is synthetic; supplier names and contact details
are fictional.
