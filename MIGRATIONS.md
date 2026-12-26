# Database & Migrations

Luka runs on **Postgres** (Prisma Postgres in production, connected through the
Vercel integration) and manages its schema with **Prisma Migrate**.

- Source of truth: [`prisma/schema.prisma`](./prisma/schema.prisma).
- Migration history: [`prisma/migrations/`](./prisma/migrations). `0_init` is the
  Postgres baseline: the full schema as it stood when we moved off MySQL.
- **No manual migrations.** `npm run build` (and so every Vercel deploy) runs
  `prisma migrate deploy`, which applies any pending migrations before
  `next build`. If a migration fails, the deploy fails and the previous
  version stays live.

## Changing the schema

```bash
# 1. edit prisma/schema.prisma
# 2. create + apply a migration against your local DB
npx prisma migrate dev --name add_something
# 3. commit schema.prisma and the new prisma/migrations/<timestamp>_add_something/
```

Deploying applies it to production. Review the generated SQL before you commit,
especially for renames: Prisma writes a rename as drop + add, so edit the SQL to
use `ALTER TABLE … RENAME COLUMN` instead.

Postgres notes:
- Index and constraint names are global per schema, not per table, so give
  every `@@index` a table-prefixed `name`.
- String comparison is case-sensitive. For user-typed lookups, such as emails,
  use `{ equals: x, mode: 'insensitive' }`.

Useful commands:

```bash
npm run db:migrate:status   # prisma migrate status
npm run db:deploy           # prisma migrate deploy (what the build runs)
npm run db:studio           # browse data
```

## Local database

`docker compose up -d postgres` starts Postgres 16 on `localhost:5434` (see
`.env.example`). Then run:

```bash
npx prisma migrate deploy
npm run dev
```

The Prisma CLI reads `.env` and Next.js reads `.env.local`, so set
`DATABASE_URL` in both.

---

## One-off: copying data from the old MySQL database

[`scripts/migrate-mysql-to-postgres.ts`](./scripts/migrate-mysql-to-postgres.ts)
copies every table from MySQL into an already-migrated Postgres database.

- It reads table, column, enum and type mappings from the Prisma schema, so
  `@map` names, `TINYINT` booleans, `DATE` vs `DATETIME` (read as UTC) and
  decimals all convert correctly.
- It copies parent tables first. A row whose required parent is missing is
  skipped, and a dangling optional FK is set to null. Both are reported.
  (MySQL let a few of these through; Postgres enforces FKs.)
- It refuses to write into a non-empty target unless you pass
  `--allow-nonempty`. With that flag, re-runs are idempotent: existing ids are
  skipped.
- It finishes with a per-table row-count and `SUM(amount)` comparison, and
  exits non-zero on a mismatch.

```bash
MYSQL_URL="mysql://user:pass@host:3306/luka_categories" \
DATABASE_URL="postgres://…prisma postgres url…" \
npm run db:migrate:from-mysql -- --dry-run     # read + validate only
```

### Production cutover runbook

1. **Get the Prisma Postgres URL.** The Vercel integration is connected with
   the `LUKA_` prefix, so its variables are `LUKA_DATABASE_URL`,
   `LUKA_POSTGRES_URL` and so on. They're marked Sensitive, so they can't be
   revealed in Vercel; generate a connection string in the Prisma Console
   instead. The app and `scripts/build.sh` prefer `LUKA_DATABASE_URL` over
   `DATABASE_URL`.
2. **Create the schema** in Prisma Postgres from your machine:
   `DATABASE_URL="<pg url>" npx prisma migrate deploy`
3. **Dry run** against production MySQL (the old `DB_*` values):
   `MYSQL_URL="mysql://…" DATABASE_URL="<pg url>" npm run db:migrate:from-mysql -- --dry-run`
4. **Copy** by running the same command without `--dry-run`. Check that the
   verification table shows ✓.
5. **Deploy** this code by pushing to `main`. The build runs `migrate deploy`,
   which is a no-op because step 2 already applied it, and the app now reads
   `DATABASE_URL`, which points at Postgres.
6. **Catch the gap.** Rows written to MySQL between step 4 and the deploy going
   live can be picked up by re-running step 4 with `--allow-nonempty`. That
   copies new rows only, not edits to existing rows. For a fully clean cut,
   avoid using the app during steps 4–5.
7. **Smoke test** login, entries, reports and the business P&L. Then delete the
   old `DB_USER` / `DB_PASSWORD` / `DB_HOST` / `DB_NAME` / `DB_PORT` vars from
   Vercel. Keep the MySQL database read-only for a while as a fallback.
