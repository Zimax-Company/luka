'use client';

import { useMemo, useState } from 'react';
import { differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { SpokeDial, chartColor } from '@/components/ui/charts';

interface Tx {
  amount: number;
  date: string;
  category: { id: string; name: string; type: 'INCOME' | 'EXPENSE' };
}

type Tab = 'EXPENSE' | 'INCOME' | 'NET';

// Entries at or under this amount count as "small spends".
const SMALL_SPEND = 5000;

function inRange(t: Tx, start: Date, end: Date) {
  const d = parseISO(t.date.slice(0, 10));
  return d >= start && d <= end;
}

// Payro-style insights for the selected period: a spoke dial, how each
// category moved against the previous period of the same length, the
// priciest day and how much small spends add up to.
export default function InsightsPanel({
  transactions,
  startDate,
  endDate,
  formatCurrency,
}: {
  transactions: Tx[];
  startDate: string;
  endDate: string;
  formatCurrency: (n: number) => string;
}) {
  const [tab, setTab] = useState<Tab>('EXPENSE');

  const data = useMemo(() => {
    const start = parseISO(startDate);
    const end = parseISO(endDate);
    const days = differenceInCalendarDays(end, start) + 1;
    const prevEnd = subDays(start, 1);
    const prevStart = subDays(prevEnd, days - 1);
    const cur = transactions.filter((t) => inRange(t, start, end));
    const prev = transactions.filter((t) => inRange(t, prevStart, prevEnd));

    const byCategory = (list: Tx[], type: 'INCOME' | 'EXPENSE') => {
      const m = new Map<string, { name: string; total: number }>();
      for (const t of list) {
        if (t.category.type !== type) continue;
        const k = t.category.id || t.category.name;
        const row = m.get(k) ?? { name: t.category.name, total: 0 };
        row.total += Math.abs(t.amount);
        m.set(k, row);
      }
      return m;
    };

    const sum = (list: Tx[], type: 'INCOME' | 'EXPENSE') =>
      list.filter((t) => t.category.type === type).reduce((a, t) => a + Math.abs(t.amount), 0);

    const movement = (type: 'INCOME' | 'EXPENSE') => {
      const now = byCategory(cur, type);
      const before = byCategory(prev, type);
      const rows = [...now.entries()].map(([k, v]) => {
        const p = before.get(k)?.total ?? 0;
        return { key: k, name: v.name, current: v.total, previous: p, change: p > 0 ? (v.total - p) / p : null };
      });
      rows.sort((a, b) => b.current - a.current);
      return rows.map((r, i) => ({ ...r, color: chartColor(i) }));
    };

    const dayTotals = new Map<string, number>();
    for (const t of cur) {
      if (t.category.type !== 'EXPENSE') continue;
      const d = t.date.slice(0, 10);
      dayTotals.set(d, (dayTotals.get(d) ?? 0) + Math.abs(t.amount));
    }
    let priciest: { day: string; total: number } | null = null;
    for (const [day, total] of dayTotals) if (!priciest || total > priciest.total) priciest = { day, total };

    const small = cur.filter((t) => t.category.type === 'EXPENSE' && Math.abs(t.amount) <= SMALL_SPEND);

    return {
      label: days > 31 ? `${format(start, 'd MMM')} – ${format(end, 'd MMM yyyy')}` : format(start, 'MMMM yyyy'),
      prevLabel: `${format(prevStart, 'd MMM')} – ${format(prevEnd, 'd MMM yyyy')}`,
      income: sum(cur, 'INCOME'),
      expense: sum(cur, 'EXPENSE'),
      expenseMove: movement('EXPENSE'),
      incomeMove: movement('INCOME'),
      priciest,
      smallCount: small.length,
      smallTotal: small.reduce((a, t) => a + Math.abs(t.amount), 0),
    };
  }, [transactions, startDate, endDate]);

  const rows = tab === 'INCOME' ? data.incomeMove : data.expenseMove;
  const segments =
    tab === 'NET'
      ? [
          { value: data.income, color: 'var(--income)' },
          { value: data.expense, color: 'var(--expense)' },
        ]
      : rows.map((r) => ({ value: r.current, color: r.color }));
  const headline = tab === 'EXPENSE' ? data.expense : tab === 'INCOME' ? data.income : data.income - data.expense;
  const headlineLabel = tab === 'EXPENSE' ? 'Spending' : tab === 'INCOME' ? 'Income' : 'Net';
  const max = rows.reduce((a, r) => Math.max(a, r.current), 0);
  // For spending, going up is bad; for income, going up is good.
  const upIsGood = tab === 'INCOME';

  return (
    <div className="mb-8 grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-card border border-border rounded-lg p-6">
        <div className="flex rounded-full border border-border bg-background p-1 mb-6" role="tablist">
          {(['EXPENSE', 'INCOME', 'NET'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${
                tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t === 'EXPENSE' ? 'Spending' : t === 'INCOME' ? 'Income' : 'Net'}
            </button>
          ))}
        </div>
        <SpokeDial size={300} segments={segments}>
          <span className="eyebrow">{headlineLabel}</span>
          <span
            className={`text-2xl font-bold tracking-tight mt-1 ${
              tab === 'NET' ? (headline >= 0 ? 'text-income' : 'text-expense') : 'text-foreground'
            }`}
          >
            {formatCurrency(headline)}
          </span>
          <span className="text-xs text-muted-foreground mt-1">{data.label}</span>
        </SpokeDial>
      </div>

      <div className="flex flex-col gap-6">
        <div className="bg-card border border-border rounded-lg p-6 flex-1">
          <div className="flex items-baseline justify-between mb-4">
            <h3 className="text-lg font-semibold text-foreground">Category movement</h3>
            <span className="text-xs text-muted-foreground">vs {data.prevLabel}</span>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No {tab === 'INCOME' ? 'income' : 'spending'} in this period.</p>
          ) : (
            <ul className="space-y-4">
              {rows.slice(0, 6).map((r) => {
                const good = r.change == null ? null : upIsGood ? r.change >= 0 : r.change <= 0;
                return (
                  <li key={r.key}>
                    <div className="flex items-center justify-between text-sm mb-1.5">
                      <span className="text-foreground">{r.name}</span>
                      <span className="flex items-baseline gap-2">
                        <span className="font-semibold text-foreground">{formatCurrency(r.current)}</span>
                        <span
                          className={`text-xs font-semibold ${
                            good == null ? 'text-brand' : good ? 'text-income' : 'text-expense'
                          }`}
                        >
                          {r.change == null ? 'new' : `${r.change >= 0 ? '+' : ''}${Math.round(r.change * 100)}%`}
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-chart-track overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${max > 0 ? Math.max(3, (r.current / max) * 100) : 0}%`,
                          background: good == null ? 'var(--brand)' : good ? 'var(--income)' : 'var(--expense)',
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="grid grid-cols-2 gap-6">
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="eyebrow mb-2">Priciest day</p>
            {data.priciest ? (
              <>
                <p className="text-xl font-bold text-foreground">{formatCurrency(data.priciest.total)}</p>
                <p className="text-xs text-muted-foreground mt-1">{format(parseISO(data.priciest.day), 'EEE d MMM')}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No spending yet</p>
            )}
          </div>
          <div className="bg-card border border-border rounded-lg p-5">
            <p className="eyebrow mb-2">Small spends</p>
            <p className="text-xl font-bold text-foreground">{formatCurrency(data.smallTotal)}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {data.smallCount} under {formatCurrency(SMALL_SPEND)}
              {data.expense > 0 && data.smallTotal > 0 ? ` · ${Math.round((data.smallTotal / data.expense) * 100)}% of spend` : ''}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
