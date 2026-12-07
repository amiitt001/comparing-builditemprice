# BuildPrice — Using Supabase PostgreSQL

BuildPrice uses one SQL dialect (PostgreSQL). It runs on PGlite out of the box; setting
`DATABASE_URL` switches the data layer to a real PostgreSQL server such as Supabase.

```
server/src/db/index.js
  DATABASE_URL set   -> node-postgres Pool (Supabase / Neon / RDS / Render / local)
  DATABASE_URL empty -> PGlite (WASM, persists to server/.data/pg)
```

No source changes are required — only configuration and a seed run.

---

## 1. Create the Supabase project

1. Sign in at <https://supabase.com/dashboard>.
2. **New project** → choose an organisation, name (e.g. `buildprice`), a strong database
   password, and a region close to your users (e.g. `ap-south-1` / Singapore).
3. Wait for provisioning to finish (1–2 minutes).

Keep the database password — it is shown only once and is needed in the connection string.

## 2. Copy the connection string

In the project: **Project Settings → Database → Connection string → URI**.

Choose the **Session pooler** (port `5432`, host `...pooler.supabase.com`) for a long-running
Express server:

```
postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

Replace `<password>` with the database password from step 1. Notes:

- **Direct connection** (`db.<project-ref>.supabase.co:5432`) is IPv6-only unless the IPv4 add-on
  is enabled. Many CI/hosting networks cannot reach it — prefer the Session pooler.
- **Transaction pooler** (port `6543`, `?pgbouncer=true`) works with this app, but it is aimed at
  serverless functions. For a long-running Express server the **Session pooler** (port `5432`) is
  the safer default; transaction mode cannot keep session state between queries.
- **`DIRECT_URL` is not read by this project.** The data layer uses `DATABASE_URL` only (the name
  comes from Prisma-style setups). Set `DATABASE_URL` to whichever pooled URL you want the server
  to use; `DIRECT_URL` can stay for external tools.
- The connection string contains the password: never commit it or paste it into a client bundle.

## 3. Configure the server

Create `server/.env` (git-ignored) from the example and fill in the values:

```powershell
Copy-Item server/.env.example server/.env
```

```dotenv
NODE_ENV=development
PORT=4000

DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
DATABASE_SSL=true
# Supabase's public root CA is committed under server/certs.
DATABASE_SSL_CA=certs/supabase-prod-ca-2021.crt
PG_POOL_MAX=10

# Generate with: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
JWT_SECRET=
JWT_EXPIRES_IN=7d

CLIENT_ORIGIN=http://localhost:5173
AUTO_SEED=false
# Required only if you explicitly enable development demo seeding.
SEED_PASSWORD=
```

`DATABASE_SSL=true` is required for Supabase. Certificate verification is always enabled.
Leave `PGLITE_DATA_DIR` unused while `DATABASE_URL` is set.

## 4. Check the connection, then create the schema

From the project root:

```powershell
npm run db:check            # read-only: connection, engine, tables, indexes, row counts
npm run db:check -- --apply # apply schema.sql (CREATE ... IF NOT EXISTS only)
```

`db:check` never prints the connection URL, password or JWT secret. It refuses to apply the schema
if `DROP` or `TRUNCATE` is present, and `schema.sql` itself only creates objects, so existing
tables and rows are left untouched.

Then, for a development/demo database only, seed the catalogue after setting a unique
`SEED_PASSWORD` in `server/.env` (there is no default):

```powershell
npm run seed
```

The seed applies `server/src/db/schema.sql` with `CREATE TABLE IF NOT EXISTS`, then builds the demo
catalogue (72 suppliers, 33 materials, 1,050 listings, 10,500 price points, 620 comparisons, 20
inquiries) plus contractor/supplier demo logins. It creates no administrator. Production refuses to
run demo seeding.

To create the schema without touching data, start the server once — `initDb()` applies the schema
on boot — or run a one-off:

```powershell
node -e "import('./server/src/db/index.js').then(async ({ initDb, db }) => { await initDb(); console.log('schema ready'); await db.close(); })"
```

## 5. Restart and verify

```powershell
npm run dev
```

Check that the API reports the Postgres engine and that data is present:

```powershell
curl http://localhost:4000/api/health
# {"data":{"status":"ok","database":"postgres",...}}

curl http://localhost:4000/api/meta
# stats: 72 suppliers, 33 materials, 1050 listings, 12 cities
```

`npm test` is unaffected: the test runner deletes `DATABASE_URL` and uses an isolated PGlite
database, so tests never touch Supabase.

## 6. Production / Render

Set the same variables on the host (do not commit them):

| Key | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Supabase Session pooler URI |
| `DATABASE_SSL` | `true` |
| `JWT_SECRET` | long random secret |
| `CLIENT_ORIGIN` | exact deployed origin |
| `AUTO_SEED` | `true` (first boot only) |

If you deploy on Render, delete the blueprint's `buildprice-db` database and point
`DATABASE_URL` at Supabase instead, or keep both and choose one. The `render.yaml` default
provisions Render Postgres — Supabase is an alternative, not additive.

## 7. Operations

- **Backups:** Supabase takes automated daily backups on paid plans; on the free plan export with
  `pg_dump "$DATABASE_URL" --no-owner --format=custom > buildprice.dump`.
- **Reset demo data:** `npm run seed` truncates the catalogue tables and rebuilds them. Never run
  it against data you want to keep.
- **Password rotation:** update the password in Supabase, then update `DATABASE_URL` locally and on
  the host. Restart the service.
- **Migrations:** the schema currently bootstraps via `schema.sql`. Before changing tables in
  production, introduce a migration tool rather than editing `schema.sql` in place.

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `ENOTFOUND db.<ref>.supabase.co` | Direct host is IPv6-only | Use the Session pooler host (`...pooler.supabase.com`) |
| `password authentication failed` | Wrong password or unencoded characters | Reset the DB password; URL-encode special characters in it |
| `self signed certificate` / TLS error | SSL not enabled | Set `DATABASE_SSL=true` |
| `/api/health` still shows `pglite` | `DATABASE_URL` not loaded | Confirm `server/.env` exists and restart; dotenv loads from the server package cwd |
| `too many connections` | Pool too large for the plan | Lower `PG_POOL_MAX` and use the pooler |
| Slow first query | Free-tier cold start / pooler | Warm the project; keep the Session pooler |
