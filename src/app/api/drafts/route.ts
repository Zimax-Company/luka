import { NextRequest, NextResponse } from 'next/server';
import { createPrismaClient } from '@/lib/prismaClient';
import { getActor } from '@/lib/actor';
import { canAccessAccount, getAccessibleAccountIds } from '@/lib/access';
import { draftExists, draftFingerprint } from '@/lib/drafts';
import { getCategoryModel } from '@/lib/categorizeStore';
import { suggestCategories } from '@/lib/categorize';

const prisma = createPrismaClient();

// GET /api/drafts — pending review-inbox drafts for accounts the user can access.
export async function GET(request: NextRequest) {
  try {
    const actor = await getActor(request);
    if (!actor) return NextResponse.json({ success: false, error: 'Not identified' }, { status: 401 });

    const accessibleIds = await getAccessibleAccountIds(actor);
    if (accessibleIds.length === 0) return NextResponse.json({ success: true, data: [] });

    const drafts = await prisma.draftEntry.findMany({
      where: { accountId: { in: accessibleIds }, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const accountIds = Array.from(new Set(drafts.map(d => d.accountId)));
    const categoryIds = Array.from(new Set(drafts.map(d => d.categoryId).filter(Boolean) as string[]));
    const [accounts, categories] = await Promise.all([
      prisma.account.findMany({ where: { id: { in: accountIds } }, select: { id: true, name: true } }),
      prisma.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true } }),
    ]);
    const accName = new Map(accounts.map(a => [a.id, a.name]));
    const catName = new Map(categories.map(c => [c.id, c.name]));

    const data = drafts.map(d => ({
      ...d,
      amount: d.amount == null ? null : Number(d.amount),
      accountName: accName.get(d.accountId) ?? null,
      categoryName: d.categoryId ? catName.get(d.categoryId) ?? null : null,
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Error in GET /api/drafts:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch drafts' }, { status: 500 });
  }
}

// Sources a client may submit. Raw text is parsed on the device; only the
// parsed fields arrive here.
const CLIENT_SOURCES = new Set(['NOTIFICATION', 'SMS', 'OCR', 'MANUAL']);

interface IncomingDraft {
  type: 'INCOME' | 'EXPENSE';
  amount: number;
  date: string; // YYYY-MM-DD
  note?: string | null;
  source: string;
}

// POST /api/drafts — { accountId, drafts: IncomingDraft[] }
// Creates review-inbox drafts (e.g. bank alerts caught by the phone's
// notification listener). Each is auto-categorised and deduplicated by
// fingerprint, so re-sending the same alert is harmless.
export async function POST(request: NextRequest) {
  try {
    const actor = await getActor(request);
    if (!actor) return NextResponse.json({ success: false, error: 'Not identified' }, { status: 401 });
    if (actor.role === 'VIEWER') {
      return NextResponse.json({ success: false, error: 'Not permitted' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const accountId: string | undefined = body?.accountId;
    const items: IncomingDraft[] = Array.isArray(body?.drafts) ? body.drafts.slice(0, 100) : [];
    if (!accountId || items.length === 0) {
      return NextResponse.json({ success: false, error: 'accountId and drafts are required' }, { status: 400 });
    }
    if (!(await canAccessAccount(actor, accountId))) {
      return NextResponse.json({ success: false, error: 'No access to this account' }, { status: 403 });
    }

    const account = await prisma.account.findUnique({ where: { id: accountId }, select: { customerId: true } });
    const model = await getCategoryModel(accountId);
    let created = 0;
    let skipped = 0;

    for (const d of items) {
      const amount = Number(d?.amount);
      const type = d?.type === 'INCOME' ? 'INCOME' : d?.type === 'EXPENSE' ? 'EXPENSE' : null;
      const date = typeof d?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null;
      const source = CLIENT_SOURCES.has(d?.source) ? d.source : null;
      if (!type || !date || !source || !(amount > 0)) {
        skipped++;
        continue;
      }
      const note = (d.note ?? '').toString().slice(0, 500) || null;
      const fingerprint = draftFingerprint({ accountId, date, amount, note });
      if (await draftExists(accountId, fingerprint)) {
        skipped++;
        continue;
      }
      const [top] = suggestCategories(model, { note, amount, type }, 1);
      await prisma.draftEntry.create({
        data: {
          customerId: account?.customerId ?? actor.customerId ?? null,
          accountId,
          categoryId: top?.categoryId ?? null,
          suggestedConf: top?.confidence ?? null,
          type,
          amount,
          note,
          date: new Date(`${date}T00:00:00.000Z`),
          source,
          status: 'PENDING',
          fingerprint,
        },
      });
      created++;
    }

    return NextResponse.json({ success: true, data: { created, skipped } }, { status: 201 });
  } catch (error) {
    console.error('Error in POST /api/drafts:', error);
    return NextResponse.json({ success: false, error: 'Failed to create drafts' }, { status: 500 });
  }
}
