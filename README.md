# Luka

A personal finance manager built with Next.js. Track income and expense
**transactions** across multiple **accounts**, organize them with
**categories**, manage **users** with role-based access, and view **reports** —
all backed by a REST API and a Postgres database.

## Tech stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript**
- **Postgres** (Prisma Postgres on Vercel) via **Prisma** (`@prisma/client`)
- Prisma Migrate, applied automatically on build (see [MIGRATIONS.md](./MIGRATIONS.md))
- **Tailwind CSS** + Radix UI + Recharts
- Docker for local development; Vercel for deployment

## Quick start

```bash
cp .env.example .env.local      # set DATABASE_URL + NEXT_PUBLIC_APP_URL
cp .env.example .env            # Prisma CLI reads .env
docker compose up -d postgres   # local Postgres on :5434
npm install
npx prisma migrate deploy       # create tables
npm run dev                     # http://localhost:3000
```

Prefer Docker? See [ENVIRONMENT.md](./ENVIRONMENT.md#docker).

Note: the old MySQL migrations seeded an `admin@example.com` / `admin123` login.
A fresh Postgres database has no users.

## Pages

`/` (dashboard) · `/transactions` · `/categories` · `/accounts` · `/reports` ·
`/users` · `/settings`

## API

Base path `/api`. Resources:

| Resource | Endpoints |
|----------|-----------|
| Auth | `POST /api/auth/login` |
| Categories | `GET/POST /api/categories`, `GET/PUT/DELETE /api/categories/{id}` |
| Transactions | `GET/POST /api/transactions`, `GET/PUT/DELETE /api/transactions/{id}`, `GET /api/transactions/summary` |
| Accounts | `GET/POST /api/accounts`, `GET/PUT/DELETE /api/accounts/{id}` |
| Users | `GET/POST /api/users`, `GET/PUT/DELETE /api/users/{id}` |
| Reports | `GET /api/reports/summary` |
| Ops | `GET /api/env-check`, `GET /api/hello` |

See [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) for request/response details
(Categories is fully documented; other resources follow the same conventions).

## Documentation

- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) — REST API reference
- [ENVIRONMENT.md](./ENVIRONMENT.md) — env vars, `.env` files, local & Docker setup
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Vercel and Docker deployment
- [MIGRATIONS.md](./MIGRATIONS.md) — database, Prisma Migrate, MySQL→Postgres cutover

## Project structure

```
src/
  app/
    api/            # REST API route handlers
    (pages)/        # dashboard, transactions, categories, accounts, reports, users, settings
    layout.tsx, page.tsx, globals.css
  components/        # React UI components (+ ui/ primitives)
  contexts/          # AuthContext
  services/          # Prisma-backed data services (account, category, transaction, user)
  lib/               # env, prisma client, utils
  types/             # shared TypeScript types
prisma/              # schema.prisma, migrations/, seed.ts
scripts/             # one-off scripts (MySQL → Postgres data copy)
```

## Common scripts

```bash
npm run dev            # start dev server
npm run build          # prisma generate && prisma migrate deploy && next build
npm start              # start production server
npm run lint           # eslint
npm run db:migrate:status # migration status (see MIGRATIONS.md)
npm run db:seed        # seed data (prisma/seed.ts)
```
