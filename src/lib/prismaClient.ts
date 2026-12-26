import { PrismaClient } from '@prisma/client';
import env from './env';

// One PrismaClient per server instance, shared by every module.
//
// Routes call createPrismaClient() at module load (50+ files). Each call used to
// open its own connection pool, so a single serverless instance could hold
// dozens of database connections and quickly exhaust Prisma Postgres's 45
// direct connections. Now every call returns the same client.
//
// The runtime URL is the pooled one (see env.RUNTIME_DATABASE_URL): PgBouncer
// mode and a small per-instance cap. Migrations at build time keep using the
// direct URL (scripts/build.sh).
const globalForPrisma = globalThis as unknown as { __lukaPrisma?: PrismaClient };

export function createPrismaClient(): PrismaClient {
  if (!globalForPrisma.__lukaPrisma) {
    globalForPrisma.__lukaPrisma = new PrismaClient({
      datasources: { db: { url: env.RUNTIME_DATABASE_URL } },
    });
  }
  return globalForPrisma.__lukaPrisma;
}
