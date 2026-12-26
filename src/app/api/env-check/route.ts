import { NextResponse } from 'next/server';
import env from '@/lib/env';

// Public diagnostics. Never return credentials: only the URL scheme, host and
// which variable the database URL came from.
export async function GET() {
  const url = env.DATABASE_URL;
  let database: Record<string, string | boolean> = { configured: false };
  try {
    const u = new URL(url);
    database = {
      configured: true,
      source: env.DATABASE_URL_SOURCE,
      scheme: u.protocol.replace(':', ''),
      host: u.hostname,
    };
  } catch {
    /* unparseable / missing */
  }

  return NextResponse.json({
    message: 'Environment Configuration Check',
    timestamp: new Date().toISOString(),
    environment: {
      NODE_ENV: env.NODE_ENV,
      IS_PRODUCTION: env.IS_PRODUCTION,
      NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL,
    },
    database,
  });
}
