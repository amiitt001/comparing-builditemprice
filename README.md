# BuildPrice

**Construction material price comparison portal for Indian builders.**

BuildPrice helps contractors, site engineers and home builders compare live material prices from
verified local suppliers, understand 10-day price trends and send structured inquiries — while
giving suppliers a catalogue workspace and admins a moderation console.

> **Status:** feature-complete capstone build. Local production build and 17-check API smoke suite pass.
> Deployment instructions for Render + managed PostgreSQL are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

---

## Contents

- [Why BuildPrice](#why-buildprice)
- [Feature highlights](#feature-highlights)
- [Pages and routes](#pages-and-routes)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Quick start](#quick-start)
- [Demo accounts](#demo-accounts)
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
| Tests | Node test runner style smoke script | 17 end-to-end API checks |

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
├─ package.json                 # npm workspaces + root scripts
├─ README.md
├─ PRD.md
├─ render.yaml                  # Render blueprint (web service + Postgres)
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
   │  └─ smoke.mjs              # 17 end-to-end checks
   └─ src/
      ├─ index.js               # app wiring, static SPA, bootstrap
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
# 1. install all workspace dependencies
npm install

# 2. run API + Vite dev server together
npm run dev
# API  → http://localhost:4000
# Web  → http://localhost:5173

# 3. optional: reseed the demo catalogue
npm run seed
```

The API auto-seeds on first boot when the database is empty (`AUTO_SEED=true`). Startup takes a few
seconds because it writes 10,500 historical price points.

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

### Using a real PostgreSQL

Set `DATABASE_URL` (and optionally `DATABASE_SSL=true`) before starting the server. The schema is
applied automatically with `CREATE TABLE IF NOT EXISTS` on boot, and the demo catalogue seeds if the
`suppliers` table is empty. Works with Render, Neon, Supabase, RDS or a local PostgreSQL 14+.

## Demo accounts

| Role | Email | Password | What to try |
| --- | --- | --- | --- |
| Contractor | `contractor@buildprice.in` | `Demo@12345` | Search, compare, bookmark, inquire |
| Supplier | `supplier@buildprice.in` | `Demo@12345` | Edit listings, respond to inquiries |
| Admin | `admin@buildprice.in` | `Admin@12345` | Verify suppliers, suspend users, export CSV |

Passwords are configurable at seed time with `SEED_PASSWORD`. **Change all demo credentials and
`JWT_SECRET` before exposing a public deployment.**

## Environment variables

### Server (`server/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Enables production CORS/logging behaviour |
| `PORT` | `4000` | HTTP port |
| `DATABASE_URL` | _(empty)_ | PostgreSQL connection string; empty uses PGlite |
| `DATABASE_SSL` | `true` in production | TLS for managed Postgres |
| `PG_POOL_MAX` | `10` | Postgres pool size |
| `PGLITE_DATA_DIR` | `.data/pg` | PGlite persistence directory (relative to `server/`) |
| `JWT_SECRET` | dev placeholder | **Required in production** — signing key |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated allowed browser origins; `*` allows all |
| `GOOGLE_CLIENT_ID` | _(empty)_ | Google OAuth client id; empty hides Google sign-in |
| `GOOGLE_CLIENT_SECRET` | _(empty)_ | Google OAuth client secret (never logged or returned) |
| `GOOGLE_CALLBACK_URL` | _(empty)_ | Must exactly match a redirect URI on the Google client |
| `CLIENT_URL` | `CLIENT_ORIGIN` | Browser origin the API returns to after Google sign-in |
| `AUTO_SEED` | `true` | Seed an empty database on boot |
| `SEED_PASSWORD` | `Demo@12345` | Password for seeded demo accounts |
| `TEST_PORT` | `4100` | Port used by `npm test` |

### Client (`client/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | _(empty)_ | Cross-origin API base. Leave empty when Express serves the SPA |
| `VITE_PROXY_TARGET` | `http://localhost:4000` | Dev-server proxy target |

Copy the checked-in examples:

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

Seven tables: `users`, `suppliers`, `materials`, `listings`, `price_history`, `bookmarks`,
`inquiries` and `comparisons`. Key relationships:

- `suppliers.user_id → users.id` (one portal account per supplier)
- `listings.supplier_id → suppliers.id`, `listings.material_id → materials.id`
- `price_history.listing_id → listings.id`
- `bookmarks(user_id, supplier_id)` composite key
- `inquiries` reference buyer, supplier and optional material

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
`npm run seed` truncates and rebuilds the catalogue; it is idempotent.

## Testing

```bash
npm test              # self-contained: boots the API on :4100 against .data/test-pg
npm run test:smoke    # against an already-running server on :4000 (override with BASE)
```

`npm test` sets `NODE_ENV=test`, uses an isolated PGlite database and runs 51 checks over real HTTP:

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
- **Sessions:** JWT signed with `JWT_SECRET` (HS256, issuer-checked), 7-day expiry, stored in a
  secure httpOnly `bp_session` cookie (`SameSite=Lax` in dev, `SameSite=None; Secure` in production)
  with a Bearer fallback for API clients. The SPA never stores the token in JS-readable storage.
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
  cookie-authenticated writes (timing-safe compare). Bearer requests and login/logout are exempt.
- **Roles:** `requireAuth` / `requireRole` middleware; roles come only from the verified token +
  database, never the client. Supplier queries always scope to the signed-in supplier, inquiry reads
  are scoped by role, and `/api/supplier/*` is supplier-only (admins get a clean 403).
- **Validation:** zod schemas for bodies, queries and params; field-level error details; JSON body
  limit 200 KB.
- **Transport & headers:** helmet, explicit CORS allow-list with credential reflection (never `*`),
  `trust proxy`, rate limits (30 auth attempts / 15 min; 1,000 API requests / 15 min).
- **SQL:** parameterised queries throughout; dynamic `ORDER BY` selected from a fixed map.
- **Operational:** no secrets in the repo; `.env` and PGlite data are git-ignored.

## Deployment

A single Render web service can host the API and the built SPA; a Render PostgreSQL instance stores
data. A `render.yaml` blueprint is included.

```bash
# local production rehearsal
npm run build
NODE_ENV=production JWT_SECRET=<long-random> CLIENT_ORIGIN=http://localhost:4000 npm start
```

Step-by-step instructions, environment values, free-tier caveats and a Vercel/Netlify + API split
alternative are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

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
