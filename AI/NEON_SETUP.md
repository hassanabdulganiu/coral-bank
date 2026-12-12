# Neon setup for Coral Bank

This repository already uses PostgreSQL via `DATABASE_URL` (`pg` in
`backend/src/db/pool.ts`). Neon is PostgreSQL-compatible, so the existing
schema and SQL queries can use Neon without a database-driver rewrite.

## 1. Link this project to the Neon project

Open a terminal in the repository root (the folder containing `package.json`).
Install and authenticate the current Neon CLI:

```bash
npm install -g neon@latest
neon login
```

Then link this repository to the Neon project shown in your Neon setup screen:

```bash
neon init -y --org-id org-floral-wildflower-16223057 --project-id orange-mud-50396562 --branch production --services postgres
```

This project currently implements its own authentication (password hashes,
JWT sessions and TOTP/2FA). Do not enable Neon Managed Auth for this app
unless you intentionally plan to migrate the existing authentication flows.
The `postgres` service is the Neon service this code currently needs.

If Neon CLI asks to create or deploy a `neon.ts` config, Postgres itself is
already part of every Neon project. Do not add an Auth service just to make
the app's existing login work.

## 2. Get the database connection string

In Neon Console, select the `production` branch and click **Connect**.
Choose the database and role, then copy the **pooled** connection string
(the hostname includes `-pooler`). It should include `sslmode=require`.

For local development, copy `backend/.env.example` to `backend/.env` and
replace the placeholder `DATABASE_URL` with the real connection string.
Never commit `.env` or paste the connection string into chat.

The backend deliberately falls back to an in-memory database if
`DATABASE_URL` is missing. That is useful for tests, but it is not persistent.
Always set `DATABASE_URL` in production.

## 3. Add environment variables to Vercel

In Vercel, open the backend service's **Settings → Environment Variables**.
Add at least:

- `DATABASE_URL` — Neon pooled connection string
- `JWT_SECRET` — long, random, private secret
- `CORS_ORIGIN` — the deployed frontend's exact origin
- `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` — strong initial admin credentials
- `INITIAL_STAFF_EMAIL` and `INITIAL_STAFF_PASSWORD` — strong initial staff credentials

Apply them to the Production environment (and Preview if needed), then redeploy.
Do not put database credentials in frontend variables such as `VITE_*`.

## 4. Important deployment checks

- Run the schema migration against the Neon production database before opening the
  app to users. The backend migration reads `backend/src/db/schema.sql`.
- Set strong initial admin/staff credentials before the first production startup.
  The current seed code has development defaults if these variables are omitted.
- Verify `/api/health`, then test registration, login, 2FA, transfers and audit logs.
- Do not use a real banking workload or store real customer funds until the
  deployment architecture, security controls, backups, monitoring and compliance
  have been independently reviewed.

## References

- Neon CLI setup: https://neon.com/docs/cli/init
- Neon connection strings: https://neon.com/docs/cli/connection-string
- Connecting an application: https://neon.com/docs/get-started/connect-neon
