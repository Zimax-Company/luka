import type { PrismaClient } from '@prisma/client';
import { lagosToday } from '@/lib/schedule';

// Smart nudges: short, actionable hints built only from the account's own
// history (no AI). Computed on request; the client hides ones the user dismissed
// (ids are stable for the period they describe, so a dismissal sticks).

export type NudgeKind = 'DUE' | 'INBOX' | 'PACE' | 'BIG' | 'SUBSCRIPTION' | 'QUIET' | 'GOOD';
export type NudgeTone = 'info' | 'warn' | 'good';

export type NudgeAction =
  | { type: 'ADD_ENTRY' }
  | { type: 'OPEN_INBOX' }
  | { type: 'OPEN_SCHEDULES' }
  | { type: 'OPEN_ENTRY'; entryId: string }
  | { type: 'OPEN_CATEGORY'; categoryId: string; categoryName: string }
  | {
      type: 'MAKE_SCHEDULE';
      accountId: string;
      categoryId: string;
      amount: number;
      note: string;
      dayOfMonth: number;
    };

export interface Nudge {
  id: string;
  kind: NudgeKind;
  tone: NudgeTone;
  title: string;
  body: string;
  actionLabel?: string;
  action?: NudgeAction;
}

export interface NudgeEntry {
  id: string;
  date: Date; // date-only (UTC midnight)
  amount: number;
  note: string;
  categoryId: string;
  categoryName: string;
  type: 'INCOME' | 'EXPENSE';
}

export interface NudgeTemplate {
  categoryId: string;
  categoryName: string;
  amount: number | null;
  note: string | null;
  nextRunOn: Date;
  autoPost: boolean;
  active: boolean;
}

export interface NudgeInput {
  accountId: string;
  today: Date; // Lagos date as UTC midnight
  entries: NudgeEntry[]; // recent history (see HISTORY_MONTHS)
  lastEntryDate: Date | null; // over all time
  templates: NudgeTemplate[];
  pendingDrafts: number;
}

export const HISTORY_MONTHS = 6;
const MAX_NUDGES = 4;
const DAY_MS = 86_400_000;

const naira = (n: number) =>
  '₦' + Math.round(n).toLocaleString('en-NG', { maximumFractionDigits: 0 });

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY_MS);
const daysIn = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Lower-case, drop digits/punctuation, collapse spaces: "DSTV  Dec" → "dstv dec".
// Month words are stripped so "DSTV Nov" and "DSTV Dec" group together.
const MONTH_WORDS = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/g;
function noteKey(note: string): string {
  return note.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(MONTH_WORDS, ' ').replace(/\s+/g, ' ').trim();
}

// A note fit to show and to save on a schedule: "DSTV Nov 2026" → "DSTV".
function billLabel(note: string): string {
  const cleaned = note
    .replace(new RegExp(MONTH_WORDS.source, 'gi'), ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/[-–·,/]+\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || note.trim();
}

// The last `n` full calendar months before `today`'s month, oldest first.
function previousMonths(today: Date, n: number): string[] {
  const out: string[] = [];
  for (let i = n; i >= 1; i--) {
    out.push(monthKey(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1))));
  }
  return out;
}

export function buildNudges(input: NudgeInput): Nudge[] {
  const { today, entries, accountId } = input;
  const thisMonth = monthKey(today);
  const day = today.getUTCDate();
  const monthDays = daysIn(today);
  const monthShare = day / monthDays;
  const expenses = entries.filter(e => e.type === 'EXPENSE');
  const nudges: Nudge[] = [];

  // 1. Schedules due in the next 3 days that won't post themselves.
  for (const t of input.templates) {
    if (!t.active || t.autoPost) continue;
    const inDays = daysBetween(today, t.nextRunOn);
    if (inDays < 0 || inDays > 3) continue;
    const label = t.note?.trim() || t.categoryName;
    const when = inDays === 0 ? 'today' : inDays === 1 ? 'tomorrow' : `in ${inDays} days`;
    nudges.push({
      id: `due:${t.categoryId}:${t.nextRunOn.toISOString().slice(0, 10)}`,
      kind: 'DUE',
      tone: 'info',
      title: `${label} is due ${when}`,
      body: t.amount ? `${naira(t.amount)} · it’ll land in your Inbox to confirm.` : 'It’ll land in your Inbox to confirm.',
      actionLabel: 'Schedules',
      action: { type: 'OPEN_SCHEDULES' },
    });
  }

  // 2. Drafts waiting for review.
  if (input.pendingDrafts > 0) {
    const n = input.pendingDrafts;
    nudges.push({
      id: `inbox:${n}:${today.toISOString().slice(0, 10)}`,
      kind: 'INBOX',
      tone: 'info',
      title: `${n} ${n === 1 ? 'entry' : 'entries'} waiting in your Inbox`,
      body: 'Approve or dismiss them so your totals stay right.',
      actionLabel: 'Review',
      action: { type: 'OPEN_INBOX' },
    });
  }

  // Monthly spend per category for the last 3 full months.
  const prev3 = previousMonths(today, 3);
  const byCatMonth = new Map<string, Map<string, number>>();
  const catName = new Map<string, string>();
  for (const e of expenses) {
    catName.set(e.categoryId, e.categoryName);
    const m = monthKey(e.date);
    const row = byCatMonth.get(e.categoryId) ?? new Map<string, number>();
    row.set(m, (row.get(m) ?? 0) + e.amount);
    byCatMonth.set(e.categoryId, row);
  }

  // 3. Unusually large expense in the last 7 days: at least 3× the category's
  //    median entry, with 5+ earlier entries to compare against.
  const big: { n: Nudge; ratio: number }[] = [];
  for (const e of expenses) {
    const age = daysBetween(e.date, today);
    if (age < 0 || age > 6) continue;
    const earlier = expenses.filter(x => x.categoryId === e.categoryId && x.id !== e.id && x.date < e.date);
    if (earlier.length < 5) continue;
    const typical = median(earlier.map(x => x.amount));
    if (typical <= 0) continue;
    const ratio = e.amount / typical;
    if (ratio < 3 || e.amount - typical < 2000) continue;
    big.push({
      ratio,
      n: {
        id: `big:${e.id}`,
        kind: 'BIG',
        tone: 'info',
        title: `Big one for ${e.categoryName}`,
        body: `${naira(e.amount)}${e.note ? ` (${e.note})` : ''} on ${WEEKDAY[e.date.getUTCDay()]} is about ${Math.round(ratio)}× your usual ${naira(typical)}.`,
        actionLabel: 'Check it',
        action: { type: 'OPEN_ENTRY', entryId: e.id },
      },
    });
  }
  big.sort((a, b) => b.ratio - a.ratio);
  // A big one usually explains its category's pace too; don't say it twice.
  const bigCategory = big[0] ? expenses.find(x => x.id === (big[0].n.action as { entryId: string }).entryId)?.categoryId : undefined;

  // 4. Category running ahead of its usual month. Needs spend in at least 2 of
  //    the last 3 months to call anything "usual"; quiet in the last 3 days of
  //    the month (nothing left to act on).
  const pace: Nudge[] = [];
  let usualTotal = 0;
  let monthTotal = 0;
  for (const [catId, row] of byCatMonth) {
    const history = prev3.map(m => row.get(m) ?? 0);
    const active = history.filter(v => v > 0).length;
    const usual = median(history);
    const spent = row.get(thisMonth) ?? 0;
    if (active >= 2) {
      usualTotal += usual;
      monthTotal += spent;
    }
    if (active < 2 || usual <= 0 || day > monthDays - 3 || catId === bigCategory) continue;
    const share = spent / usual;
    if (share >= 1 && spent - usual >= 1000) {
      pace.push({
        id: `pace:${catId}:${thisMonth}:over`,
        kind: 'PACE',
        tone: 'warn',
        title: `${catName.get(catId)} has passed its usual month`,
        body: `${naira(spent)} so far against about ${naira(usual)} in a typical month.`,
        actionLabel: 'See entries',
        action: { type: 'OPEN_CATEGORY', categoryId: catId, categoryName: catName.get(catId) ?? '' },
      });
    } else if (share >= 0.8 && share > monthShare + 0.25) {
      pace.push({
        id: `pace:${catId}:${thisMonth}`,
        kind: 'PACE',
        tone: 'warn',
        title: `${catName.get(catId)} is at ${Math.round(share * 100)}% of your usual month`,
        body: `It’s only the ${ordinal(day)}. Typical month: about ${naira(usual)}.`,
        actionLabel: 'See entries',
        action: { type: 'OPEN_CATEGORY', categoryId: catId, categoryName: catName.get(catId) ?? '' },
      });
    }
  }
  pace.sort((a, b) => (a.id.endsWith(':over') ? -1 : 0) - (b.id.endsWith(':over') ? -1 : 0));
  if (big[0]) nudges.push(big[0].n);
  nudges.push(...pace.slice(0, 2));

  // 5. Looks like a subscription: same note + category in each of the last 3
  //    months, amounts within 10%, and no schedule for it yet.
  const groups = new Map<string, NudgeEntry[]>();
  for (const e of expenses) {
    const key = noteKey(e.note);
    if (key.length < 3) continue;
    const g = `${e.categoryId}|${key}`;
    groups.set(g, [...(groups.get(g) ?? []), e]);
  }
  const subs: { n: Nudge; spread: number }[] = [];
  for (const [, list] of groups) {
    const months = new Set(list.map(e => monthKey(e.date)));
    if (!prev3.every(m => months.has(m))) continue;
    const recent = list.filter(e => prev3.includes(monthKey(e.date)) || monthKey(e.date) === thisMonth);
    const amounts = recent.map(e => e.amount);
    const mid = median(amounts);
    if (mid <= 0 || amounts.some(a => Math.abs(a - mid) / mid > 0.1)) continue;
    const sample = list[list.length - 1];
    const scheduled = input.templates.some(
      t =>
        t.active &&
        t.categoryId === sample.categoryId &&
        ((t.note && noteKey(t.note) === noteKey(sample.note)) ||
          (t.amount != null && Math.abs(t.amount - mid) / mid <= 0.1)),
    );
    if (scheduled) continue;
    const days = recent.map(e => e.date.getUTCDate());
    const dom = Math.round(median(days));
    const label = billLabel(sample.note);
    subs.push({ spread: Math.max(...days) - Math.min(...days), n: {
      id: `sub:${sample.categoryId}:${noteKey(sample.note)}`,
      kind: 'SUBSCRIPTION',
      tone: 'info',
      title: `${label.charAt(0).toUpperCase()}${label.slice(1)} looks like a monthly bill`,
      body: `About ${naira(mid)} every month, around the ${ordinal(dom)}. Make it a schedule so Luka drafts it for you?`,
      actionLabel: 'Make a schedule',
      action: {
        type: 'MAKE_SCHEDULE',
        accountId,
        categoryId: sample.categoryId,
        amount: Math.round(mid * 100) / 100,
        note: label,
        dayOfMonth: Math.min(Math.max(dom, 1), 28),
      },
    } });
  }
  subs.sort((a, b) => a.spread - b.spread);
  if (subs[0]) nudges.push(subs[0].n);

  // 6. Gone quiet: nothing logged for 3+ days (only for accounts in use).
  if (input.lastEntryDate) {
    const gap = daysBetween(input.lastEntryDate, today);
    if (gap >= 3 && gap <= 60) {
      nudges.push({
        id: `quiet:${input.lastEntryDate.toISOString().slice(0, 10)}`,
        kind: 'QUIET',
        tone: 'info',
        title: `Nothing logged for ${gap} days`,
        body: 'Catch up in one go: “fuel 15k Monday, lunch 3,500 yesterday”.',
        actionLabel: 'Ask Luka',
        action: { type: 'ADD_ENTRY' },
      });
    }
  }

  // 7. Good news late in the month: overall spending well under usual.
  if (day >= 20 && usualTotal > 0 && monthTotal > 0) {
    const projected = monthTotal / monthShare;
    if (projected < usualTotal * 0.85) {
      nudges.push({
        id: `good:${thisMonth}`,
        kind: 'GOOD',
        tone: 'good',
        title: 'Spending is lighter than usual',
        body: `${naira(monthTotal)} so far; on track for about ${Math.round((1 - projected / usualTotal) * 100)}% less than a typical month.`,
      });
    }
  }

  return nudges.slice(0, MAX_NUDGES);
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Load what buildNudges needs for one account and compute.
export async function computeNudges(prisma: PrismaClient, accountId: string, now = new Date()): Promise<Nudge[]> {
  const today = lagosToday(now);
  const since = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - HISTORY_MONTHS, 1));
  const [rows, last, templates, pendingDrafts] = await Promise.all([
    prisma.entry.findMany({
      where: { accountId, date: { gte: since, lte: today } },
      select: {
        id: true,
        date: true,
        amount: true,
        note: true,
        categoryId: true,
        category: { select: { name: true, type: true } },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.entry.findFirst({ where: { accountId, date: { lte: today } }, orderBy: { date: 'desc' }, select: { date: true } }),
    prisma.recurringTemplate.findMany({
      where: { accountId, active: true },
      select: {
        categoryId: true,
        amount: true,
        note: true,
        nextRunOn: true,
        autoPost: true,
        active: true,
      },
    }),
    prisma.draftEntry.count({ where: { accountId, status: 'PENDING' } }),
  ]);

  const templateCats = templates.length
    ? await prisma.category.findMany({
        where: { id: { in: [...new Set(templates.map(t => t.categoryId))] } },
        select: { id: true, name: true },
      })
    : [];
  const templateCatName = new Map(templateCats.map(c => [c.id, c.name]));

  return buildNudges({
    accountId,
    today,
    entries: rows.map(r => ({
      id: r.id,
      date: r.date,
      amount: Number(r.amount),
      note: r.note ?? '',
      categoryId: r.categoryId,
      categoryName: r.category.name,
      type: r.category.type as 'INCOME' | 'EXPENSE',
    })),
    lastEntryDate: last?.date ?? null,
    templates: templates.map(t => ({
      categoryId: t.categoryId,
      categoryName: templateCatName.get(t.categoryId) ?? 'Schedule',
      amount: t.amount == null ? null : Number(t.amount),
      note: t.note,
      nextRunOn: t.nextRunOn,
      autoPost: t.autoPost,
      active: t.active,
    })),
    pendingDrafts,
  });
}
