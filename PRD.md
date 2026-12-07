# BuildPrice — Product Requirements Document (PRD)

| Field | Value |
| --- | --- |
| Product | BuildPrice — Construction Material Price Comparison Portal |
| Version | 1.0 (capstone submission) |
| Date | November 2026 |
| Author | BuildPrice team |
| Status | Implemented — pending public deployment |
| Stack | React 18 + Vite · Node.js/Express · PostgreSQL / PGlite |
| Repository | `project2/` (npm workspaces monorepo) |

---

## 1. Executive summary

BuildPrice is a full-stack portal that makes construction material pricing transparent for Indian
builders. Buyers search a catalogue of cement, TMT steel, bricks, sand, aggregates, tiles, plumbing
and wood products, compare live quotes from verified local suppliers, review price trends and send
inquiries. Suppliers maintain their catalogue and answer inquiries; admins verify suppliers and
moderate accounts.

The delivered application is a 13-route responsive React SPA backed by a 10-router Express API and a
PostgreSQL-compatible schema. It can run with zero database installation (PGlite/WASM) or against a
managed PostgreSQL instance. A deterministic demo dataset (72 suppliers, 33 materials, 1,050
listings) fills every screen on first launch.

**Deliverable status:** platform complete, supplier onboarding and admin panel complete, automated
tests passing, deployment configuration and runbook included. A public URL remains outstanding
because no hosting account/credentials were available in the build environment.

## 2. Problem statement

Construction material procurement in India is fragmented and price-opaque:

- Prices vary by city, brand, grade and supplier scale, and change week to week.
- Buyers call multiple suppliers for quotes and still lack a benchmark for a “fair” price.
- Supplier discovery is word-of-mouth or local market visits; verification is informal.
- Small suppliers have no digital storefront or structured inbound lead channel.
- Historical price movement is invisible, so buyers cannot time purchases.

The result is avoidable cost overruns, slow procurement and weak negotiating leverage for small
builders. BuildPrice centralises the market into one comparable, filterable surface.

## 3. Goals and objectives

### Product goals

1. **Compare quickly** — surface lowest, average and highest live quotes for every material in a
   chosen city in a single view.
2. **Buy locally** — rank suppliers by verified status, rating and real distance.
3. **Reduce risk** — show seller verification, stock status, delivery radius and recent price moves.
4. **Close the loop** — let buyers inquire and suppliers respond without leaving the platform.
5. **Operate the marketplace** — give admins verification, moderation and reporting tools.

### Business objectives

- Become the default price-check destination for small and mid-size contractors.
- Convert supplier listings into qualified, structured leads.
- Build a defensible price-history dataset that enables future forecasting and a price index.

### Success metrics (targets for a pilot city)

| Metric | Target | Instrumentation today |
| --- | --- | --- |
| Weekly active buyers | 150 in Bengaluru | `comparisons` events per user |
| Search → comparison click-through | ≥ 45% | `comparisons` table |
| Inquiry conversion (comparison → inquiry) | ≥ 12% | `inquiries` vs `comparisons` |
| Supplier response rate within 48 h | ≥ 70% | `inquiries.status`, `responded_at` |
| Verified supplier share | ≥ 60% | `suppliers.verified` |
| Median search API latency | < 150 ms p95 | morgan logs / health checks |
| Mobile sessions completing a comparison | ≥ 55% | client analytics (future) |

Baseline demo figures already expose the first five through the admin overview and meta endpoints.

## 4. Scope

### In scope (v1)

- Public material catalogue with text search, category/city/price filters, sorting and pagination.
- Material comparison view with all supplier offers, lowest-price highlight, savings and trend.
- Supplier directory and supplier profile pages with catalogue and inquiry entry point.
- Contractor registration/login, bookmarks, comparison history, inquiry threads, account settings.
- Supplier registration and portal: KPI summary, listing CRUD, profile editing, inquiry responses.
- Admin console: KPIs, 14-day activity, user suspension, supplier verification, price-update feed,
  CSV export.
- Responsive UI (desktop, tablet, small phone), keyboard skip link and reduced-motion support.
- Seed catalogue, API smoke tests and deployment documentation.

### Out of scope (v1)

- Real-time payments, escrow, credit terms or GST invoicing.
- Delivery logistics, dispatch tracking or freight quote calculation.
- Native mobile apps.
- Live supplier price feeds/ERP integrations; prices are seeded or supplier-entered.
- Document upload/KYC file storage (verification is an admin toggle).
- Multi-language UI; copy is English with Indian currency/number formatting.
- Email/SMS notifications; inquiry updates are in-app only.
- Public price-index API or ML forecasting.

### Assumptions

- Suppliers self-report prices; verification asserts identity, not price accuracy.
- A “city” selection is a sufficient proxy for local market and distance origin.
- Buyers compare per-unit prices; landed cost (freight, taxes) is a later phase.
- Demo data is synthetic and clearly labelled.

## 5. Personas

### 5.1 Ravi — site contractor (primary buyer)

- Runs 2–3 residential projects, buys cement/steel/sand weekly.
- Mobile-first, often on site with patchy connectivity.
- Needs: fast price check, trustworthy suppliers nearby, a way to request a bulk rate.
- Success: finds the lowest in-stock quote within two minutes and sends an inquiry.

### 5.2 Meera — home builder (secondary buyer)

- Building once, unfamiliar with market rates and grades.
- Needs: plain-language material specs, price ranges, verified supplier profiles.
- Success: understands a fair price band and shortlists two suppliers.

### 5.3 Arjun — supplier owner (seller)

- Runs a mid-size cement/steel depot.
- Needs: a digital catalogue, control over prices/stock, qualified leads.
- Success: keeps 20 listings current and responds to inquiries the same day.

### 5.4 Priya — platform admin (operator)

- Owns supply quality and marketplace trust.
- Needs: verification queue, account moderation, activity and price-update visibility, exportable data.
- Success: verifies credible suppliers and spots anomalous price changes quickly.

### 5.5 Secondary: procurement engineer

- Compares brands and specifications across projects and needs a repeatable record of comparisons.

## 6. User journeys

1. **Anonymous price check:** Landing → search “cement” → filter Bengaluru → open material → compare
   offers/trend → open supplier profile → prompted to sign in to inquire.
2. **Contractor inquiry:** Register/login → comparison → “Send inquiry” (quantity, phone, message) →
   track status in dashboard/inquiries → supplier replies → close thread.
3. **Supplier onboarding:** Register as supplier → profile created → supplier studio → add listings
   with price/stock/min order → appear in directory (unverified until admin approval) → respond to
   inquiry.
4. **Admin verification:** Admin login → overview → supplier list filtered to unverified → review
   profile → verify → supplier badge and filter reflect the change.
5. **Price monitoring:** Admin overview → recent price-update feed and 14-day comparison series →
   export CSV for analysis.

## 7. Functional requirements

Priority: **P0** = launch blocker, **P1** = expected, **P2** = nice to have.

### 7.1 Authentication and accounts

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-A1 | Register as contractor or supplier with name, email, password, city, phone | P0 | Valid submit returns 201 + session; duplicate email returns 409; weak password returns 400 with field error |
| FR-A2 | Sign in with email/password | P0 | Correct credentials return user + token and set httpOnly cookie; wrong password returns 401 without leaking which field failed |
| FR-A3 | Persist and restore session | P0 | Reload keeps user signed in; `/auth/me` returns profile; expired/invalid token returns 401 and client clears state |
| FR-A4 | Sign out | P0 | Cookie cleared, client token removed, protected routes redirect to login |
| FR-A5 | Update profile (name, phone, city, company) | P1 | Persisted and reflected in nav/account; validation errors shown inline |
| FR-A6 | Change password | P1 | Requires current password; new password policy enforced; other sessions remain valid (documented) |
| FR-A7 | Role-based access | P0 | Contractor cannot open supplier studio or admin APIs (403); supplier cannot open buyer dashboard; unauthenticated users redirect to `/login` with return path |
| FR-A8 | Account suspension | P1 | Suspended user cannot sign in or use an existing token; admin can reactivate |

### 7.2 Material discovery

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-M1 | Paginated material list with live aggregates | P0 | Shows lowest/highest/avg, offer count, supplier count, last update; empty states handled |
| FR-M2 | Text search across name, brand, category, specification | P0 | Multi-token AND search; case-insensitive; ≤80 chars; no SQL injection |
| FR-M3 | Filters: category, city, min/max price | P0 | Combining filters narrows results; invalid values return 400; pagination total reflects filters |
| FR-M4 | Sort: popular, price low/high, name, updated, savings | P1 | Each sort produces deterministic ordering; ties broken by name |
| FR-M5 | Responsive filter drawer | P1 | Under 900 px filters open in an off-canvas drawer with backdrop, scroll lock and Escape-to-close |
| FR-M6 | Trend context | P1 | Detail shows recent vs prior average and percentage direction over 70-day history |

### 7.3 Price comparison

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-C1 | Show every active offer for a material | P0 | Offers include supplier, city, price, rating, verified flag, stock, min order, delivery, distance, last update |
| FR-C2 | Highlight exactly one lowest price | P0 | Lowest in-stock offer flagged; highest and savings displayed; out-of-stock excluded from comparison maths |
| FR-C3 | City-scoped comparison | P0 | Selecting a city limits offers and stats to that city; clearing restores national view |
| FR-C4 | Offer sorting | P1 | Price, rating, distance and recency sorts; distance uses the selected city origin |
| FR-C5 | Record comparison events | P1 | Opening a comparison can record user (if signed in), material and city for analytics |
| FR-C6 | Out-of-stock handling | P1 | Out-of-stock listings remain visible but cannot be the lowest or count toward savings |

### 7.4 Supplier discovery and profiles

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-S1 | Supplier directory with search, city, category, verified filters | P0 | Results paginate; total count independent of limit; verified filter exact |
| FR-S2 | Sort by rating, name, listing count, nearest | P1 | “Nearest” orders by haversine distance from the selected city and returns `distanceKm` |
| FR-S3 | Supplier profile with verified badge, GSTIN, rating, delivery radius, address, contact | P0 | All fields render; missing optional fields degrade gracefully |
| FR-S4 | Full supplier catalogue on profile | P0 | Lists material, price, stock, min order, delivery, price change and update time |
| FR-S5 | Bookmark/unbookmark supplier | P1 | Toggle persists per user; button reflects state; list appears on dashboard |
| FR-S6 | Inquiry entry point | P0 | Signed-in contractor can open the inquiry modal prefilled with the supplier; guests are routed to login |

### 7.5 Inquiries

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-I1 | Send inquiry with supplier, optional material, quantity, phone, message | P0 | 201 on success; 10–1,000 char message; phone format validated; supplier/material must exist |
| FR-I2 | Role-scoped lists | P0 | Contractors see only their threads; suppliers see inquiries addressed to them; admins see all |
| FR-I3 | Supplier response | P0 | Supplier can reply to own inquiry, sets status `responded` and timestamp |
| FR-I4 | Close inquiry | P1 | Buyer (or admin) can close; closed threads cannot be re-opened by supplier response |
| FR-I5 | Status visibility | P1 | Open/responded/closed counts and badges visible by role |

### 7.6 Supplier portal

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-SP1 | Studio workspace for suppliers only | P0 | Non-suppliers get 403/redirect; supplier only sees own data |
| FR-SP2 | KPI summary | P1 | Listing count, in-stock count, average price, open inquiries, profile completeness |
| FR-SP3 | Create listing | P0 | Material, price > 0, stock, min order, delivery, notes validated; duplicate material for same supplier rejected |
| FR-SP4 | Update listing | P0 | Price/stock/terms update immediately and record a price-history point on price change |
| FR-SP5 | Delete listing | P1 | Removes listing after confirmation; material remains in catalogue |
| FR-SP6 | Edit supplier profile | P1 | Company description, address, phone, delivery radius, category persist and appear publicly |

### 7.7 Admin console

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-AD1 | KPI overview | P0 | Users, suppliers, verified %, materials, listings, inquiries, comparisons, 14-day series |
| FR-AD2 | User moderation | P0 | Filter by role/status; suspend/reactivate; suspended users blocked at login and token check |
| FR-AD3 | Supplier verification | P0 | Verify/unverify with timestamp; public badge and verified filter update |
| FR-AD4 | Price-update monitoring | P1 | Recent listing changes with material, supplier, old/new price and delta |
| FR-AD5 | CSV report | P1 | Authenticated download with correct headers and escaped fields |
| FR-AD6 | Admin-only isolation | P0 | Every `/api/admin/*` route returns 403 for contractor/supplier roles |

### 7.8 Cross-cutting UX

| ID | Requirement | Priority | Acceptance criteria |
| --- | --- | --- | --- |
| FR-U1 | Responsive layout | P0 | No horizontal overflow at 360, 390, 768, 1024, 1440 px; header collapses to burger under 900 px |
| FR-U2 | Accessible navigation | P0 | Skip link targets `#main-content`; landmarks, labels, focus states; dialogs close on Escape |
| FR-U3 | Loading, empty and error states | P1 | Every data view has spinner, empty copy and retryable error message |
| FR-U4 | Reduced motion | P2 | Animations disabled under `prefers-reduced-motion` |
| FR-U5 | Indian formatting | P1 | ₹ with `en-IN` grouping and Lakh/Crore abbreviations for large values |

## 8. Non-functional requirements

### 8.1 Performance

- Material search API p95 < 150 ms for the seeded 1,050-listing dataset on a single vCPU; measured
  ~10–40 ms locally.
- Initial SPA payload ≤ 350 KB JS (gzip ≈ 94 KB) and ≤ 100 KB CSS (gzip ≈ 18 KB).
- Search input debounced client-side; aborted in-flight requests when filters change.
- Pagination capped at 48 rows; queries constrained and indexed on city/category/material/supplier.
- Long lists render as tables with horizontal scroll on mobile rather than unbounded grids.

### 8.2 Security

- Passwords hashed with scrypt (per-user salt, constant-time compare); never returned by the API.
- JWT with configurable secret and 7-day expiry; httpOnly, SameSite=Lax cookie + Bearer fallback.
- Role middleware on every privileged route; supplier data scoped by `user_id`.
- zod validation for all query/body/param input; parameterised SQL only; fixed sort whitelist.
- helmet security headers; production CORS allow-list; body limit 200 KB.
- Rate limits: 30 auth attempts / 15 min per IP, 1,000 API requests / 15 min.
- Secrets via environment only; `.env` and database files git-ignored.

### 8.3 Reliability and operations

- Health endpoint reports database connectivity for uptime checks.
- Automatic schema migration on boot (idempotent DDL).
- Automatic seed only when the database is empty; safe restarts.
- Graceful SIGINT/SIGTERM shutdown closes HTTP listener and database pool.
- Central error handler returns consistent JSON and logs server-side errors without stack leaks.
- Single-service deployment serves SPA and API from one origin.

### 8.4 Compatibility and accessibility

- Evergreen Chrome, Edge, Firefox, Safari; mobile widths from 360 px.
- WCAG 2.1 AA intent: contrast, focus visibility, semantic headings, labelled form controls,
  skip link, keyboard-operable nav/filters/modals, `aria-live` for async status.
- Touch targets ≥ 40 px on primary mobile controls.

### 8.5 Maintainability

- npm workspaces separate `client` and `server`; shared scripts at root.
- Small route modules by domain; shared validation, auth, geo and error utilities.
- Deterministic seed generator and a single SQL schema usable by PGlite and PostgreSQL.
- Self-contained test command suitable for CI.

## 9. Information architecture

```
Public
├─ /                     Landing: value proposition, live stats, categories, featured materials
├─ /materials            Catalogue + filters (search, category, city, price, sort)
│  └─ /materials/:slug   Comparison: offers, lowest/highest/savings, trend, inquiry
├─ /suppliers            Directory + filters (city, category, verified, sort incl. nearest)
│  └─ /suppliers/:id     Profile, catalogue, contact, inquiry
├─ /login  /register     Authentication
Buyer
├─ /dashboard            Bookmarks, recent comparisons, inquiry summary
├─ /inquiries            Threads, replies, close
Supplier
├─ /supplier             Studio: KPIs, listings CRUD, profile, inquiries
Admin
├─ /admin                KPIs, series, users, suppliers, price feed, CSV
Any signed-in
└─ /account              Profile, password, session info
```

## 10. Data model

PostgreSQL 14+ compatible; same DDL runs on PGlite.

| Table | Key columns | Notes |
| --- | --- | --- |
| `users` | `id`, `name`, `email` (unique lower), `password_hash`, `role`, `status` | Roles: contractor, supplier, admin; status: active, suspended |
| `suppliers` | `id`, `user_id` (unique FK), `company_name`, `city`, `state`, `category`, `lat/lng`, `rating`, `verified`, `delivery_radius_km`, `gstin` | One portal account per supplier; coordinates power distance |
| `materials` | `id`, `name`, `slug` (unique), `category`, `brand`, `unit`, `unit_note`, `specification`, `accent` | 33 seeded materials; slug resolves a generated studio image |
| `listings` | `id`, `supplier_id`, `material_id`, `price`, `stock_status`, `min_order_qty`, `delivery_available`, `notes`, `updated_at` | Unique (supplier, material); price > 0 |
| `price_history` | `id`, `listing_id`, `price`, `recorded_at` | 70 days of points per listing (10,500 seeded) |
| `bookmarks` | `user_id`, `supplier_id`, `created_at` | Composite PK |
| `inquiries` | `id`, `material_id?`, `supplier_id`, `user_id`, `quantity`, `message`, `contact_phone`, `status`, `response` | Status: open, responded, closed |
| `comparisons` | `id`, `user_id?`, `material_id`, `city`, `created_at` | Analytics events; anonymous allowed |

Indexes cover user email, supplier city/category, material category, listing material/supplier,
price-history `(listing_id, recorded_at)`, inquiry supplier/user and comparison time.

## 11. API design

REST/JSON under `/api`. Responses: `{ data, meta? }`; errors `{ error: { message, details? } }`.
Auth: httpOnly cookie or Bearer token. See the full table in [`README.md`](README.md#api-reference).

Highlights:

- `GET /api/materials` — CTE aggregates offers per material, joins lowest offer and 10-day trend,
  then filters/sorts/paginates.
- `GET /api/materials/:slug` — full offer list, stats, 70-day trend, optional city scope and sort.
- `GET /api/suppliers` — count query plus row query; “nearest” uses a haversine `ORDER BY` with
  city-origin parameters.
- `POST /api/comparisons` — records analytics with optional auth.
- `PATCH /api/supplier/listings/:id` — ownership-checked update; records history on price change.
- `GET /api/admin/report.csv` — streamed CSV price book.

## 12. Pricing and comparison logic

1. **Offer base** — listings joined to suppliers, excluding `out_of_stock`, optionally city-scoped.
2. **Aggregate** — min/max/avg price, offer count, distinct supplier count, last update per material.
3. **Lowest** — `DISTINCT ON (material)` ordered by price then rating; exactly one badge.
4. **Savings** — `highest − lowest`; percent savings derived for display.
5. **Trend** — recent 10-day average vs prior 40-day average; percentage change with direction.
6. **Distance** — haversine from city centre (`CITIES` table) to supplier coordinates, rounded to 0.1 km.
7. **Price history** — seeded 70-day series with category volatility and city multipliers; supplier
   edits append a new point so trends stay live.

## 13. UX and design

- **Visual language:** warm editorial serif headings (Fraunces) with geometric sans body (Manrope),
  ink/navy surfaces and per-category accent colours; each material also has a local studio-style SVG
  product image, mapped by slug and rendered through a shared `MaterialArt` component with the
  category artwork as a fallback.
- **Navigation:** sticky header, primary links, role-aware actions, city selector, mobile burger with
  full-screen nav.
- **Forms:** inline validation, disabled/submitting states, clear success/error toasts.
- **Data density:** cards for scanning, tables for catalogues, badges for stock/verification/status.
- **Mobile:** single-column stacking, filter drawer, scrollable tables, collapsed auth side panel,
  larger tap targets, safe-area padding.
- **Empty/error:** helpful copy and retry actions; no dead ends.

## 14. Analytics and KPIs

Events captured in the database today:

- `comparisons` — material, city, user (nullable), timestamp → demand by material/city, 14-day series.
- `inquiries` — supplier, buyer, material, quantity, status, response time → lead conversion and SLA.
- `bookmarks` — saved suppliers → intent signal.
- Listing `updated_at` / `price_history` — catalogue freshness and volatility.

Admin dashboard computes platform KPIs and a 14-day comparison series. Recommended next events:
search terms, filter usage, zero-result searches, inquiry modal abandonment.

## 15. Testing and quality plan

| Layer | Coverage |
| --- | --- |
| API smoke | 17 checks: health, meta, search, comparison correctness, suppliers, auth, bookmarks, inquiries, supplier CRUD/permissions, admin KPIs/permissions, registration validation |
| Build | `npm run build` must succeed with no type/import errors |
| Production mode | SPA root, deep links and `/api/*` verified from a single Express process |
| Manual responsive | 360/390/768/1024/1440 px; burger nav, filter drawer, tables, modals |
| Manual role matrix | Guest/contractor/supplier/admin across protected routes |
| Security review | Password hashing, token handling, role guards, SQL parameterisation, rate limits |
| Data integrity | Seed idempotency; unique (supplier, material); price > 0; FK cascades |

**Run:** `npm test` (isolated PGlite on port 4100) and `npm run test:smoke` (running server).

## 16. Deployment and operations

- **Primary:** Render web service (Node) + Render PostgreSQL, single origin, SPA served by Express.
  Blueprint: [`render.yaml`](render.yaml). Build: `npm install --include=dev && npm run build`.
  Start: `npm start`. Health check: `/api/health`.
- **Alternative:** Vercel/Netlify frontend with `VITE_API_URL` pointing at a separate API service;
  requires `CLIENT_ORIGIN` on the API.
- **Required production env:** `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGIN`.
- **Ops:** health checks, restart-safe migrations, auto-seed only when empty, graceful shutdown.
- **Free-tier caveats:** Render free web services sleep after inactivity; free Postgres is
  time-limited. Use a small paid plan for evaluation windows.
- Full runbook: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## 17. Risks and mitigations

| Risk | Impact | Likelihood | Mitigation |
| --- | --- | --- | --- |
| Supplier prices are stale or inaccurate | Buyer trust erodes | High | Show “last updated”, verification badge, history; future freshness scoring and penalties |
| Cold starts on free hosting | Slow first load during demo | Medium | Uptime ping, paid instance, or warm-up before evaluation |
| Distance uses city centre, not site address | “Nearest” approximate | Medium | Documented; future geocoded site address/pincode |
| No file-based KYC | Verification is lightweight | Medium | Admin review of GSTIN/profile; document upload in phase 2 |
| Synthetic demo data perceived as real | Credibility | Medium | Clear labelling; seed is deterministic and replaceable |
| Single JWT secret compromise | Account takeover | Low | Long random secret, rotation procedure, short expiry option |
| No email notifications | Suppliers miss leads | Medium | Dashboard badges and status filters; email/SMS in phase 2 |
| CSV export growth on large datasets | Memory/latency | Low | Cap rows/stream in production; current dataset small |
| PGlite data loss on ephemeral hosts | Data reset | Medium | Use managed Postgres in production; PGlite only for local/demo |

## 18. Milestones

| Phase | Scope | Status |
| --- | --- | --- |
| M1 — Foundation | Schema, seed, auth, API scaffolding, design system | Done |
| M2 — Discovery | Materials list/detail, comparison, supplier directory/profile | Done |
| M3 — Transactions | Bookmarks, comparisons, inquiries, dashboards | Done |
| M4 — Supplier & admin | Studio CRUD, admin moderation, CSV | Done |
| M5 — Quality | Responsive layer, accessibility, self-contained tests, production SPA mode | Done |
| M6 — Documentation | README, PRD, env examples, Render blueprint, runbook | Done |
| M7 — Launch | Public deployment, smoke test against live URL, submission | Blocked on hosting access |

## 19. Acceptance criteria (v1)

- [x] 13 routes implemented and reachable; protected routes redirect by role.
- [x] Material search returns realistic Indian prices with city filters and six sorts.
- [x] Comparison shows all offers, one lowest-price highlight, savings and trend.
- [x] Supplier directory supports verification/city/category filters and nearest sorting.
- [x] Supplier profile shows catalogue, verification, contact and inquiry action.
- [x] Contractor can register, sign in, bookmark, compare, inquire and manage account.
- [x] Supplier can register, manage listings/profile and respond to inquiries.
- [x] Admin can view KPIs, verify suppliers, suspend users and export CSV.
- [x] Validation, role guards, hashed passwords, rate limits and security headers in place.
- [x] Mobile layout works from 360 px; burger nav and filter drawer functional.
- [x] `npm test` passes all 17 checks without a manually started server.
- [x] `npm run build` and production single-service mode verified locally.
- [x] README, PRD, env examples, Render blueprint and deployment guide written.
- [ ] Public live URL deployed and re-tested (requires hosting account/credentials).

## 20. Future roadmap

**Phase 2 (next 3 months)**

- Supplier self-onboarding with GSTIN/document upload and an approval queue.
- Email/SMS inquiry notifications and response SLA reminders.
- Saved searches and price-drop alerts.
- Pincode/site-address geocoding for precise delivery distance and freight estimates.
- Landed-cost comparison (freight, taxes, payment terms).

**Phase 3 (6–12 months)**

- Price forecasting and a public city/material price index.
- Supplier ratings from verified transactions; review moderation.
- Logistics partner integration and delivery scheduling.
- Regional-language UI and voice search for site use.
- Mobile apps / PWA with offline price sheets.

## 21. Appendix

### Development accounts and administrator bootstrap

The development seed creates contractor and supplier demo logins with the operator-supplied
`SEED_PASSWORD`; no password is committed to this document. It deliberately creates no
administrator. Bootstrap the first administrator with a random one-time password:

```bash
ADMIN_EMAIL=you@example.in npm run admin:bootstrap
```

The admin panel stays locked until that password is changed from **Account settings**. Production
refuses demo seeding. See the deployment guide for retiring legacy demo accounts.

### Seed snapshot

72 suppliers (47 verified) · 33 materials · 9 categories · 12 cities · 1,050 listings · 10,500
price-history points · 620 comparisons · 20 inquiries · 17 demo users (no administrator).

### Glossary

- **TMT** — Thermo-Mechanically Treated steel bars.
- **OPC/PPC** — Ordinary Portland Cement / Portland Pozzolana Cement.
- **Brass** — 100 cubic feet; common sand volume unit.
- **CFT** — cubic feet.
- **PGlite** — PostgreSQL compiled to WebAssembly, persisted to disk for zero-install demos.
