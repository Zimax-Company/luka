import { NextRequest, NextResponse } from 'next/server';
import { getActor } from '@/lib/actor';
import { canAccessAccount } from '@/lib/access';
import { createPrismaClient } from '@/lib/prismaClient';
import { computeNudges } from '@/lib/nudges';

const prisma = createPrismaClient();

// GET /api/nudges?accountId=…
// Smart nudges for one personal account, built from its own history.
// Business accounts get none (they use orders/costs, not entries).
export async function GET(request: NextRequest) {
  try {
    const actor = await getActor(request);
    if (!actor) return NextResponse.json({ success: false, error: 'Not identified' }, { status: 401 });

    const accountId = new URL(request.url).searchParams.get('accountId');
    if (!accountId) return NextResponse.json({ success: false, error: 'accountId is required' }, { status: 400 });
    if (!(await canAccessAccount(actor, accountId))) {
      return NextResponse.json({ success: false, error: 'No access to this account' }, { status: 403 });
    }

    const account = await prisma.account.findUnique({ where: { id: accountId }, select: { mode: true } });
    if (!account || account.mode === 'BUSINESS') return NextResponse.json({ success: true, data: [] });

    const nudges = await computeNudges(prisma, accountId);
    return NextResponse.json({ success: true, data: nudges });
  } catch (error) {
    console.error('nudges failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load nudges' }, { status: 500 });
  }
}
