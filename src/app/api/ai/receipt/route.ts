import { NextRequest, NextResponse } from 'next/server';
import { getActor } from '@/lib/actor';
import { canAccessAccount } from '@/lib/access';
import { GeminiError, geminiJson } from '@/lib/gemini';
import { refundAiCall, takeAiCall } from '@/lib/aiUsage';
import { getCategoryModel } from '@/lib/categorizeStore';
import { suggestCategories } from '@/lib/categorize';

export const maxDuration = 60;

const MAX_IMAGES = 5;
const MAX_IMAGE_B64 = 1_500_000; // ~1.1 MB per photo after base64; the app resizes first

const PROMPT = `You read photos of a shop receipt or bill (often Nigerian, amounts in Naira).
The photos may be several overlapping sections of ONE long receipt, top to bottom:
merge them and list each line item only once.
Reply with JSON only, exactly this shape:
{"merchant": string|null, "date": "YYYY-MM-DD"|null, "currency": string|null,
 "items": [{"name": string, "quantity": number|null, "unitPrice": number|null, "amount": number}],
 "subtotal": number|null, "tax": number|null, "total": number|null}
Rules: amounts are plain numbers (no symbols or commas). "amount" is the line total
(quantity x unit price). Leave out discounts as items but they reduce the total.
"total" is the final amount paid. Dates on Nigerian receipts are day-first.
Use null when something is not visible. If the photo is not a receipt, return all nulls and no items.`;

// Forces plain numbers (not "36,066.25" strings) in the model's reply.
const nullableNumber = { type: ['number', 'null'] };
const nullableString = { type: ['string', 'null'] };
const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    merchant: nullableString,
    date: nullableString,
    currency: nullableString,
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          quantity: nullableNumber,
          unitPrice: nullableNumber,
          amount: { type: 'number' },
        },
        required: ['name', 'amount'],
      },
    },
    subtotal: nullableNumber,
    tax: nullableNumber,
    total: nullableNumber,
  },
  required: ['items', 'total'],
};

type Raw = {
  merchant?: unknown;
  date?: unknown;
  currency?: unknown;
  items?: unknown;
  subtotal?: unknown;
  tax?: unknown;
  total?: unknown;
};

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const str = (v: unknown, max = 120): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

function clean(raw: Raw) {
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map(i => {
      const it = (i ?? {}) as Record<string, unknown>;
      const name = str(it.name, 80);
      const amount = num(it.amount);
      return name && amount != null && amount > 0
        ? { name, quantity: num(it.quantity), unitPrice: num(it.unitPrice), amount }
        : null;
    })
    .filter((i): i is NonNullable<typeof i> => !!i)
    .slice(0, 100);
  const date = str(raw.date, 10);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
  return {
    merchant: str(raw.merchant, 60),
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today ? date : null,
    currency: str(raw.currency, 8),
    items,
    subtotal: num(raw.subtotal),
    tax: num(raw.tax),
    total: num(raw.total) ?? (items.length ? items.reduce((s, i) => s + i.amount, 0) : null),
  };
}

// POST /api/ai/receipt — { images: [{ data: base64, mimeType }], accountId? }
// Reads one receipt (possibly several overlapping photos) with Gemini and
// returns merchant/date/items/total, plus a suggested category when accountId is given.
export async function POST(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

  let body: { images?: { data?: string; mimeType?: string }[]; accountId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
  }
  const images = (body.images ?? []).filter(i => typeof i?.data === 'string' && i.data.length > 0);
  if (!images.length || images.length > MAX_IMAGES) {
    return NextResponse.json({ success: false, error: `Send 1 to ${MAX_IMAGES} photos` }, { status: 400 });
  }
  // Vercel rejects request bodies over ~4.5 MB.
  if (images.some(i => i.data!.length > MAX_IMAGE_B64) || images.reduce((n, i) => n + i.data!.length, 0) > 4_000_000) {
    return NextResponse.json({ success: false, error: 'A photo is too large' }, { status: 413 });
  }

  if (!(await takeAiCall(actor.id, 'RECEIPT'))) {
    return NextResponse.json(
      { success: false, code: 'DAILY_LIMIT', error: 'You have used today’s AI receipt scans.' },
      { status: 429 },
    );
  }

  try {
    const raw = await geminiJson<Raw>(
      [
        ...images.map(i => ({
          type: 'image' as const,
          mime_type: i.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
          data: i.data!,
        })),
        { type: 'text' as const, text: PROMPT },
      ],
      // 'high' thinking makes Flash-Lite add up totals correctly (~4s).
      { schema: RECEIPT_SCHEMA, thinking: 'high', timeoutMs: 25_000 },
    );
    const receipt = clean(raw);

    let categoryId: string | null = null;
    if (body.accountId && receipt.total != null && (await canAccessAccount(actor, body.accountId))) {
      const model = await getCategoryModel(body.accountId);
      const [top] = suggestCategories(model, { note: receipt.merchant, amount: receipt.total, type: 'EXPENSE' }, 1);
      categoryId = top?.categoryId ?? null;
    }
    return NextResponse.json({ success: true, data: { ...receipt, categoryId } });
  } catch (e) {
    await refundAiCall(actor.id, 'RECEIPT');
    if (e instanceof GeminiError) {
      const status = e.kind === 'NOT_CONFIGURED' ? 503 : e.kind === 'RATE_LIMITED' ? 429 : 502;
      console.error('AI receipt:', e.message);
      return NextResponse.json({ success: false, code: e.kind, error: e.message }, { status });
    }
    console.error('AI receipt error:', e);
    return NextResponse.json({ success: false, error: 'Could not read the receipt' }, { status: 500 });
  }
}
