import { NextRequest, NextResponse } from 'next/server';
import { getActor } from '@/lib/actor';
import { canAccessAccount } from '@/lib/access';
import { createPrismaClient } from '@/lib/prismaClient';
import { GeminiError, geminiJson } from '@/lib/gemini';
import { refundAiCall, takeAiCall } from '@/lib/aiUsage';

export const maxDuration = 30;

const prisma = createPrismaClient();
const MAX_TEXT = 600;
const MAX_ENTRIES = 10;

type RawEntry = {
  type?: unknown;
  amount?: unknown;
  category?: unknown;
  note?: unknown;
  date?: unknown;
};

const SCHEMA = {
  type: 'object',
  properties: {
    entries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['EXPENSE', 'INCOME'] },
          amount: { type: 'number' },
          category: { type: ['string', 'null'] },
          note: { type: 'string' },
          date: { type: 'string' },
        },
        required: ['type', 'amount', 'note', 'date'],
      },
    },
  },
  required: ['entries'],
};

function lagosDate(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(d);
}

function prompt(text: string, categories: { key: string; name: string; type: string }[]): string {
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'long' }).format(new Date());
  return `You turn a short note about money into ledger entries for a Nigerian personal finance app (amounts in Naira).
Today is ${weekday} ${lagosDate()}.
The note: """${text}"""

Rules:
- One entry per separate amount ("lunch 3500 and taxi 2k" is two entries).
- "amount" is a plain positive number: "2k" = 2000, "1.5m" = 1500000, "3,500" = 3500.
- "type" is INCOME for money received (salary, got paid, refund, sold) and EXPENSE otherwise.
- "category" is the key of the best matching category below with the same type, or null if none fits.
- "note" is a short description in the user's words, without the amount (e.g. "Lunch", "Uber to office").
- "date" is YYYY-MM-DD. Resolve words like "yesterday" or "on Friday" from today; default to today. Never a future date.
- If the note has no amount at all, return no entries.

Categories (key: name [type]):
${categories.map(c => `${c.key}: ${c.name} [${c.type}]`).join('\n') || '(none)'}`;
}

// POST /api/ai/quick-add — { text, accountId }
// Parses free text (typed or spoken) into draft entries for the app to confirm.
// Nothing is saved here.
export async function POST(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

  let body: { text?: string; accountId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
  }
  const text = (body.text ?? '').trim();
  if (!text) return NextResponse.json({ success: false, error: 'Say or type what you spent' }, { status: 400 });
  if (text.length > MAX_TEXT) {
    return NextResponse.json({ success: false, error: 'That is too long, keep it to a few items' }, { status: 400 });
  }
  if (!body.accountId || !(await canAccessAccount(actor, body.accountId))) {
    return NextResponse.json({ success: false, error: 'Choose an account you can use' }, { status: 403 });
  }

  const cats = await prisma.category.findMany({
    where: { accountId: body.accountId },
    select: { id: true, name: true, type: true },
    orderBy: { name: 'asc' },
  });
  // Short keys keep the prompt small and stop the model inventing ids.
  const keyed = cats.map((c, i) => ({ key: `c${i + 1}`, id: c.id, name: c.name, type: c.type }));
  const byKey = new Map(keyed.map(c => [c.key, c]));

  if (!(await takeAiCall(actor.id, 'QUICK_ADD'))) {
    return NextResponse.json(
      { success: false, code: 'DAILY_LIMIT', error: 'You have used today’s AI quick-adds.' },
      { status: 429 },
    );
  }

  try {
    const raw = await geminiJson<{ entries?: RawEntry[] }>(
      [{ type: 'text', text: prompt(text, keyed) }],
      { schema: SCHEMA, thinking: 'low', timeoutMs: 20_000 },
    );
    const today = lagosDate();

    const entries = (Array.isArray(raw.entries) ? raw.entries : [])
      .slice(0, MAX_ENTRIES)
      .map(e => {
        const type = e.type === 'INCOME' ? 'INCOME' : 'EXPENSE';
        const amount = typeof e.amount === 'number' && Number.isFinite(e.amount) ? Math.round(e.amount * 100) / 100 : 0;
        if (amount <= 0) return null;
        const note = typeof e.note === 'string' ? e.note.trim().slice(0, 120) : '';
        const date =
          typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date <= today ? e.date : today;
        let cat = typeof e.category === 'string' ? byKey.get(e.category) : undefined;
        if (cat && cat.type !== type) cat = undefined;
        // No good match: leave it blank for the user to pick. (The history-based
        // suggester is overconfident when a type has only one category.)
        const categoryId = cat?.id ?? null;
        const name = cats.find(c => c.id === categoryId)?.name ?? null;
        return { type, amount, note, date, categoryId, categoryName: name };
      })
      .filter((e): e is NonNullable<typeof e> => !!e);

    if (!entries.length) await refundAiCall(actor.id, 'QUICK_ADD');
    return NextResponse.json({ success: true, data: { entries } });
  } catch (e) {
    await refundAiCall(actor.id, 'QUICK_ADD');
    if (e instanceof GeminiError) {
      const status = e.kind === 'NOT_CONFIGURED' ? 503 : e.kind === 'RATE_LIMITED' ? 429 : 502;
      console.error('AI quick-add:', e.message);
      return NextResponse.json({ success: false, code: e.kind, error: e.message }, { status });
    }
    console.error('AI quick-add error:', e);
    return NextResponse.json({ success: false, error: 'Could not understand that' }, { status: 500 });
  }
}
