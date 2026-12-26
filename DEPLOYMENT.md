# Deployment

Luka deploys to **Vercel** (primary) and can also run as a **Docker** container.

## Build

The build command (used by both `npm run build` and Vercel) is:

```
prisma generate && next build
```

`build:vercel` is an identical alias. `.npmrc` sets `legacy-peer-deps=true`, so
installs tolerate React 19 peer-dependency ranges.

## Vercel

### Git integration (recommended)

1. Push the repo to GitHub/GitLab/Bitbucket.
2. At [vercel.com](https://vercel.com): **Import Project** → select the repo →
   **Deploy**. Vercel auto-detects Next.js.
3. From then on: every push to `main` is a Production deploy; every pull request
   gets a Preview deploy.

### CLI

```bash
npm install -g vercel
vercel login
vercel            # first run: set up & link the project
vercel --prod     # deploy to production
vercel logs       # view logs
```

### What `vercel.json` configures

- `framework: nextjs`, `buildCommand: npm run build`
- Routes all `/api/*` requests to the API functions
- Pins `NODE_ENV=production`

### Required production env vars

Set these in the Vercel dashboard (see [ENVIRONMENT.md](./ENVIRONMENT.md)):

- **`LUKA_DATABASE_URL`**: set automatically by the Prisma Postgres integration
  (connected with the `LUKA_` prefix). The build (`scripts/build.sh`) maps it to
  `DATABASE_URL` for `prisma migrate deploy`, and `src/lib/env.ts` prefers it at
  runtime.
- **`NEXT_PUBLIC_APP_URL`** *(optional)* — your deployed URL,
  e.g. `https://<your-app>.vercel.app`.
- `NODE_ENV` is already set by `vercel.json` — no need to add it.

> The build needs a reachable database because it runs `prisma migrate deploy`.
> On Vercel, the integration's `DATABASE_URL` provides it.

### After deploying

Migrations have already run as part of the build (see [MIGRATIONS.md](./MIGRATIONS.md)).
Smoke-test the API:

```bash
curl https://<your-app>/api/hello
```

## Docker

Production image (`Dockerfile`, `node:22-alpine`, runs `npm start`):

```bash
docker build -t luka-app:prod .
docker run -d -p 3001:3000 --name luka-prod --env-file .env.production luka-app:prod
```

Or with Compose (brings up the app plus a Postgres service):

```bash
docker compose up app-prod postgres
```

A fresh Postgres container starts empty. Run migrations once it's up
(`docker compose exec app-dev npx prisma migrate deploy`).

## Pre-deploy checklist

- [ ] `npm run build` succeeds locally (or `docker build .`)
- [ ] TypeScript compiles with no errors
- [ ] Core APIs work locally (`/api/categories`, `/api/transactions`, `/api/users`)
- [ ] `vercel.json`, `package.json`, `tsconfig.json` present and correct
- [ ] `.gitignore` excludes `.env*` (except `.env.example`) and `.next`
- [ ] Production env vars set in Vercel
- [ ] New migrations committed under `prisma/migrations/` (the build applies them)
