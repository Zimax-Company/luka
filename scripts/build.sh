#!/bin/sh
# Build entrypoint (Vercel runs `npm run build`).
# The Prisma CLI reads env("DATABASE_URL"), but on Vercel the Prisma Postgres
# integration is connected with the LUKA_ prefix, so map it across first.
set -e
export DATABASE_URL="${LUKA_DATABASE_URL:-$DATABASE_URL}"
case "$DATABASE_URL" in
  postgres://*|postgresql://*) ;;
  *) echo "✗ No Postgres URL: set LUKA_DATABASE_URL or DATABASE_URL (got scheme '${DATABASE_URL%%:*}')" >&2; exit 1 ;;
esac
npx prisma generate
npx prisma migrate deploy
npx next build
