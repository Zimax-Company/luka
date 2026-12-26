'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { authFetch } from '@/lib/api';
import { ENTRIES_CHANGED, openAskLuka } from '@/components/AskLuka';
import type { Nudge, NudgeAction } from '@/lib/nudges';

// Smart nudges on the dashboard, built from the account's own history.
// Dismissed ids are remembered in this browser; ids are tied to the period
// they describe, so a fresh situation shows up again.

const DISMISSED_KEY = 'luka.dismissedNudges.v1';
const KEEP = 200;

function readDismissed(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]');
  } catch {
    return [];
  }
}

const ICON: Record<Nudge['kind'], string> = {
  DUE: '🔔',
  INBOX: '📥',
  PACE: '📈',
  BIG: '🧾',
  SUBSCRIPTION: '🔁',
  QUIET: '✦',
  GOOD: '🌱',
};

export function actionHref(a: NudgeAction): string | null {
  switch (a.type) {
    case 'OPEN_INBOX':
      return '/inbox';
    case 'OPEN_SCHEDULES':
      return '/schedules';
    case 'OPEN_ENTRY':
      return `/entries?entry=${encodeURIComponent(a.entryId)}`;
    case 'OPEN_CATEGORY':
      return `/entries?categoryId=${encodeURIComponent(a.categoryId)}`;
    case 'MAKE_SCHEDULE': {
      const q = new URLSearchParams({
        new: '1',
        accountId: a.accountId,
        categoryId: a.categoryId,
        amount: String(a.amount),
        note: a.note,
        day: String(a.dayOfMonth),
      });
      return `/schedules?${q.toString()}`;
    }
    default:
      return null;
  }
}

export default function NudgeCards({ accountId }: { accountId?: string | null }) {
  const router = useRouter();
  const [nudges, setNudges] = useState<Nudge[]>([]);
  const [dismissed, setDismissed] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return setNudges([]);
    try {
      const res = await authFetch(`/api/nudges?accountId=${encodeURIComponent(accountId)}`);
      const json = await res.json();
      setNudges(json?.success && Array.isArray(json.data) ? json.data : []);
    } catch {
      setNudges([]);
    }
  }, [accountId]);

  useEffect(() => {
    setDismissed(readDismissed());
    load();
    window.addEventListener(ENTRIES_CHANGED, load);
    return () => window.removeEventListener(ENTRIES_CHANGED, load);
  }, [load]);

  const dismiss = (id: string) => {
    const next = [...readDismissed().filter(x => x !== id), id].slice(-KEEP);
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    setDismissed(next);
  };

  const visible = dismissed ? nudges.filter(n => !dismissed.includes(n.id)) : [];
  if (!visible.length) return null;

  const tone = (n: Nudge) =>
    n.tone === 'warn'
      ? { chip: 'bg-expense/15', text: 'text-expense', border: 'border-expense/60 hover:bg-expense/10' }
      : n.tone === 'good'
        ? { chip: 'bg-income/15', text: 'text-income', border: 'border-income/60 hover:bg-income/10' }
        : { chip: 'bg-brand/15', text: 'text-brand', border: 'border-brand/60 hover:bg-brand/10' };

  const act = (a: NudgeAction) => {
    if (a.type === 'ADD_ENTRY') return openAskLuka();
    const href = actionHref(a);
    if (href) router.push(href);
  };

  return (
    <section aria-label="Nudges" className={`mb-8 grid gap-4 ${visible.length > 1 ? 'md:grid-cols-2' : ''}`}>
      {visible.map(n => {
        const t = tone(n);
        return (
          <div key={n.id} className="flex flex-col rounded-2xl border border-border bg-card p-5">
            <div className="flex items-start gap-3">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base ${t.chip} ${t.text}`} aria-hidden="true">
                {ICON[n.kind]}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-foreground">{n.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{n.body}</p>
              </div>
              <button
                type="button"
                onClick={() => dismiss(n.id)}
                aria-label="Dismiss"
                title="Dismiss"
                className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:text-foreground">
                ✕
              </button>
            </div>
            {n.action ? (
              <button
                type="button"
                onClick={() => act(n.action!)}
                className={`mt-4 self-start rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${t.border} ${t.text}`}>
                {n.actionLabel ?? 'Open'}
              </button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
