'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { authFetch } from '@/lib/api';
import { RingStat, SpokeDial, chartColor, formatRatio } from '@/components/ui/charts';
import { ENTRIES_CHANGED, MicIcon, SparkIcon, openAskLuka } from '@/components/AskLuka';
import NudgeCards from '@/components/NudgeCards';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';

interface DashboardSummary {
  year: number | 'all';
  availableYears: number[];
  totals: {
    income: number;
    expenses: number;
    net: number;
  };
  statistics: {
    totalTransactions: number;
    incomeTransactions: number;
    expenseTransactions: number;
    avgTransactionAmount: number;
    lastTransactionDate: string;
    categoryBreakdown: Record<string, {
      count: number;
      total: number;
      type: string;
    }>;
  };
}

interface RecentTransaction {
  id: string;
  date: string;
  note: string;
  amount: number;
  category: {
    name: string;
    type: 'INCOME' | 'EXPENSE';
  };
}

interface CategoryComparison {
  categoryId?: string;
  name: string;
  type: 'INCOME' | 'EXPENSE';
  current: number;
  previous: number;
  changePct: number | null;
}

interface MonthlyComparison {
  accountId?: string;
  month: string;
  previousMonth: string;
  categories: CategoryComparison[];
}

interface DashboardAccount {
  id: string;
  name: string;
}

interface OnboardingStep {
  key: string;
  title: string;
  done: boolean;
}

interface OnboardingState {
  steps: OnboardingStep[];
  complete: boolean;
  dismissed: boolean;
}

// Map a step key to its call-to-action destination.
const STEP_CTA: Record<string, { href: string; label: string }> = {
  account: { href: '/accounts', label: 'Create an account' },
  category: { href: '/categories', label: 'Add a category' },
};

const CURRENT_YEAR = new Date().getFullYear();

export default function DashboardContent() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [recentTransactions, setRecentTransactions] = useState<RecentTransaction[]>([]);
  const [comparison, setComparison] = useState<MonthlyComparison | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [accounts, setAccounts] = useState<DashboardAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The dashboard defaults to the current calendar year; 'all' shows every year.
  const [year, setYear] = useState<number | 'all'>(CURRENT_YEAR);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const { permissions } = useAuth();
  const { activeAccount, activeAccountId } = useActiveAccount();
  const canAsk = !!permissions?.canCreateTransactions && activeAccount?.mode !== 'BUSINESS';
  // Reload figures after entries are added from Ask Luka.
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    const bump = () => setReloadKey(k => k + 1);
    window.addEventListener(ENTRIES_CHANGED, bump);
    return () => window.removeEventListener(ENTRIES_CHANGED, bump);
  }, []);

  // New-customer setup checklist. Hidden once complete or dismissed.
  useEffect(() => {
    const fetchOnboarding = async () => {
      try {
        const res = await authFetch('/api/onboarding');
        const data = await res.json();
        if (data.success) setOnboarding(data.data);
      } catch {
        // Non-critical: the checklist simply won't render.
      }
    };
    fetchOnboarding();
  }, []);

  const dismissOnboarding = async () => {
    // Optimistically hide the card, then persist the dismissal.
    setOnboarding((prev) => (prev ? { ...prev, dismissed: true } : prev));
    try {
      await authFetch('/api/onboarding/dismiss', { method: 'POST' });
    } catch {
      // Ignore: it will reappear on next load if the request failed.
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        setIsLoading(true);

        // Scoped to the account the user chose (as on mobile); the header
        // names it, so the figures must be that account's alone.
        const scope = activeAccountId ? `&accountId=${encodeURIComponent(activeAccountId)}` : '';
        const yearQuery = `year=${year}${scope}`;
        const [summaryResponse, transactionsResponse] = await Promise.all([
          authFetch(`/api/entries/summary?${yearQuery}`),
          authFetch(`/api/entries?limit=5&${yearQuery}`)
        ]);

        const summaryData = await summaryResponse.json();
        const transactionsData = await transactionsResponse.json();

        if (summaryData.success) {
          setSummary(summaryData.data);
          if (Array.isArray(summaryData.data.availableYears)) {
            setAvailableYears(summaryData.data.availableYears);
          }
        }

        if (transactionsData.success) {
          setRecentTransactions(transactionsData.data.slice(0, 5));
        }

      } catch (err) {
        setError('Failed to fetch dashboard data');
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [year, reloadKey, activeAccountId]);

  // Accounts are access-scoped by the API; load once and default to the first.
  useEffect(() => {
    const fetchAccounts = async () => {
      try {
        const res = await authFetch('/api/accounts');
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          setAccounts(data.data);
          if (data.data.length > 0) {
            // Start on the active account; still switchable in the card.
            setSelectedAccountId(
              (prev) =>
                prev ||
                (data.data.some((a: DashboardAccount) => a.id === activeAccountId) ? activeAccountId! : data.data[0].id)
            );
          }
        }
      } catch {
        // Non-critical: the comparison card simply stays empty without accounts.
      }
    };

    fetchAccounts();
  }, []);

  // The "Top categories vs last month" card is account-scoped and enforced
  // server-side; re-fetch whenever the chosen account changes.
  useEffect(() => {
    if (!selectedAccountId) {
      setComparison(null);
      return;
    }

    let cancelled = false;
    const fetchComparison = async () => {
      try {
        setComparisonLoading(true);
        const res = await authFetch(
          `/api/entries/monthly-comparison?accountId=${encodeURIComponent(selectedAccountId)}`
        );
        const data = await res.json();
        if (!cancelled && data.success) {
          setComparison(data.data);
        }
      } catch {
        if (!cancelled) setComparison(null);
      } finally {
        if (!cancelled) setComparisonLoading(false);
      }
    };

    fetchComparison();
    return () => {
      cancelled = true;
    };
  }, [selectedAccountId]);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN'
    }).format(amount);
  };

  // Change badge for a category's % change vs the previous month.
  // null => brand new this month; >0 green up; <0 red down; 0 grey flat.
  const renderChangeBadge = (changePct: number | null) => {
    if (changePct === null) {
      return (
        <span className="px-2 py-1 rounded text-xs font-medium bg-brand/15 text-brand">
          New
        </span>
      );
    }
    const rounded = Math.round(changePct);
    if (rounded > 0) {
      return (
        <span className="px-2 py-1 rounded text-xs font-medium bg-income/15 text-income">
          ▲ {rounded}%
        </span>
      );
    }
    if (rounded < 0) {
      return (
        <span className="px-2 py-1 rounded text-xs font-medium bg-expense/15 text-expense">
          ▼ {Math.abs(rounded)}%
        </span>
      );
    }
    return (
      <span className="px-2 py-1 rounded text-xs font-medium bg-muted-foreground/15 text-muted-foreground">
        0%
      </span>
    );
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric'
    });
  };

  // Merge current year into the option list so it's always selectable even with no data yet.
  const yearOptions = Array.from(new Set([CURRENT_YEAR, ...availableYears])).sort((a, b) => b - a);

  const yearFilter = (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Year">
      {[...yearOptions.map((y) => ({ key: String(y), label: String(y), value: y as number | 'all' })), { key: 'all', label: 'All', value: 'all' as const }].map((opt) => {
        const on = year === opt.value;
        return (
          <button
            key={opt.key}
            onClick={() => setYear(opt.value)}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
              on ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );

  if (isLoading) {
    return (
      <div className="container mx-auto px-6 py-8 max-w-6xl">
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="text-lg text-muted-foreground">Loading dashboard...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-6 py-8 max-w-6xl">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold mb-2 text-foreground">Dashboard</h1>
          <p className="eyebrow mt-1">
            {year === 'all' ? 'All-time overview' : `Overview · ${year}`}
          </p>
        </div>
        {yearFilter}
      </div>

      {canAsk && (
        <button
          type="button"
          onClick={openAskLuka}
          className="mb-8 flex w-full items-center gap-3 rounded-full border border-border bg-card px-5 py-3.5 text-left transition-colors hover:bg-accent">
          <SparkIcon className="h-5 w-5 shrink-0 text-brand" />
          <span className="flex-1 truncate text-muted-foreground">Ask Luka: “lunch 3,500 and taxi 2k”</span>
          <MicIcon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
        </button>
      )}

      {canAsk && <NudgeCards accountId={activeAccount?.id} />}

      {/* New-customer onboarding checklist */}
      {onboarding && !onboarding.complete && !onboarding.dismissed && (() => {
        const firstUndone = onboarding.steps.find((s) => !s.done);
        const cta = firstUndone ? STEP_CTA[firstUndone.key] : undefined;
        const doneCount = onboarding.steps.filter((s) => s.done).length;
        return (
          <div className="mb-8 rounded-xl border border-brand/30 bg-brand/5 p-6">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="flex items-center gap-3">
                <span className="text-2xl">👋</span>
                <div>
                  <h3 className="text-lg font-semibold text-foreground">Welcome to Luka!</h3>
                  <p className="text-sm text-muted-foreground">
                    Finish setting up your workspace ({doneCount}/{onboarding.steps.length} done)
                  </p>
                </div>
              </div>
              <button
                onClick={dismissOnboarding}
                className="text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0"
              >
                Dismiss
              </button>
            </div>

            <ul className="space-y-2 mb-4">
              {onboarding.steps.map((step) => (
                <li key={step.key} className="flex items-center gap-3">
                  <span
                    className={`flex items-center justify-center w-6 h-6 rounded-full shrink-0 ${
                      step.done
                        ? 'bg-income/20 text-income'
                        : 'border-2 border-border text-transparent'
                    }`}
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </span>
                  <span className={step.done ? 'text-muted-foreground line-through' : 'text-foreground'}>
                    {step.title}
                  </span>
                </li>
              ))}
            </ul>

            {cta && (
              <Link
                href={cta.href}
                className="inline-flex items-center gap-2 px-4 py-2 bg-brand hover:opacity-90 text-brand-foreground rounded-lg text-sm font-medium transition-colors"
              >
                {cta.label}
                <span aria-hidden>→</span>
              </Link>
            )}
          </div>
        );
      })()}

      {error && (
        <div className="mb-6 p-4 bg-expense/15 border border-expense/40 rounded-lg text-expense">
          {error}
        </div>
      )}

      {/* Hero: spoke dial + headline figures */}
      {summary && (() => {
        const { income, expenses, net } = summary.totals;
        const spend = Object.entries(summary.statistics.categoryBreakdown)
          .filter(([, d]) => d.type === 'EXPENSE' && d.total > 0)
          .sort((x, y) => y[1].total - x[1].total)
          .map(([name, d], i) => ({ name, total: Math.abs(d.total), color: chartColor(i) }));
        const kept = income > 0 ? net / income : 0;
        const spent = income > 0 ? expenses / income : 0;
        const top = spend[0];
        const topShare = top && expenses > 0 ? top.total / expenses : 0;
        const period = year === 'all' ? 'overall' : `in ${year}`;
        const totalTx = summary.statistics.totalTransactions;
        const insight =
          income === 0 && expenses === 0
            ? null
            : expenses > income
              ? `You've spent ${formatCurrency(expenses - income)} more than you earned ${period}.`
              : top && topShare >= 0.25
                ? `${top.name} is ${Math.round(topShare * 100)}% of your spending ${period}. Trimming it by 10% keeps ${formatCurrency(top.total * 0.1)} more.`
                : income > 0
                  ? `You've kept ${Math.round(kept * 100)}% of what came in ${period}. Nice.`
                  : null;
        return (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
              <div className="border border-border rounded-lg bg-card p-6 flex flex-col items-center justify-center">
                <SpokeDial
                  size={300}
                  segments={[
                    ...(net > 0 ? [{ value: net, color: 'var(--income)' }] : []),
                    ...spend.map((x) => ({ value: x.total, color: x.color })),
                  ]}
                  needle={income > 0 ? spent : undefined}
                >
                  <span className="eyebrow">Balance</span>
                  <span className="text-2xl font-bold text-foreground tracking-tight mt-1">{formatCurrency(net)}</span>
                  {income > 0 && (
                    <span className={`text-xs font-bold mt-1 ${kept >= 0 ? 'text-income' : 'text-expense'}`}>
                      {kept >= 0 ? `▲ ${formatRatio(kept)} kept` : `▼ ${formatRatio(-kept)} over income`}
                    </span>
                  )}
                </SpokeDial>
                {income > 0 && <p className="text-xs text-muted-foreground mt-3">Needle: share of income spent</p>}
              </div>

              <div className="flex flex-col gap-6">
                <div className="border border-border rounded-lg bg-card p-5 grid grid-cols-2 divide-x divide-border">
                  <div className="flex items-center gap-3 pr-4">
                    <span className="w-10 h-10 rounded-md bg-income/15 text-income flex items-center justify-center text-lg font-bold">↓</span>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Income</p>
                      <p className="text-lg font-bold text-foreground truncate">{formatCurrency(income)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 pl-4">
                    <span className="w-10 h-10 rounded-md bg-expense/15 text-expense flex items-center justify-center text-lg font-bold">↑</span>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Spent</p>
                      <p className="text-lg font-bold text-foreground truncate">{formatCurrency(expenses)}</p>
                    </div>
                  </div>
                </div>

                {insight && (
                  <div className="border border-border rounded-lg bg-card p-5 flex gap-3">
                    <span className="text-brand text-lg leading-6">✦</span>
                    <p className="text-sm text-foreground leading-6">{insight}</p>
                  </div>
                )}

                <div className="border border-border rounded-lg bg-card p-5 grid grid-cols-4 gap-2">
                  {income > 0 && net < 0 ? (
                    <RingStat ratio={-net / income} label="Overspent" color="var(--expense)" />
                  ) : (
                    <RingStat ratio={income > 0 ? kept : null} label="Kept" color="var(--chart-1)" />
                  )}
                  <RingStat
                    ratio={income > 0 ? spent : null}
                    label="Spent"
                    color="var(--chart-2)"
                    overColor="var(--expense)"
                  />
                  <RingStat ratio={topShare} label="Top cat" color="var(--chart-3)" />
                  <RingStat
                    ratio={totalTx > 0 ? summary.statistics.expenseTransactions / totalTx : 0}
                    label="Exp. entries"
                    color="var(--chart-5)"
                  />
                </div>
              </div>
            </div>

            {spend.length > 0 && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-3">
                  <span className="eyebrow">Spending by category</span>
                  <Link href="/reports" className="text-sm text-muted-foreground hover:text-foreground">See all</Link>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {spend.slice(0, 6).map((x) => (
                    <div key={x.name} className="border border-border rounded-md bg-card p-3 flex items-center gap-3">
                      <span
                        className="w-9 h-9 rounded-[10px] flex items-center justify-center text-sm font-extrabold shrink-0"
                        style={{ background: x.color, color: '#0b0a09' }}
                      >
                        {x.name.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground truncate">{x.name}</p>
                        <p className="text-sm font-bold text-foreground truncate">{formatCurrency(x.total)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        );
      })()}

      {/* Top categories vs last month — account-scoped, rendered as stat cards */}
      {accounts.length > 0 && (
        <div className="mb-8">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-xl font-semibold text-foreground mb-1">Top categories vs last month</h3>
              {comparison && (
                <p className="text-sm text-muted-foreground">
                  {comparison.month} compared with {comparison.previousMonth}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="comparison-account" className="text-sm text-muted-foreground">Account</label>
              <select
                id="comparison-account"
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="bg-input border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none"
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.name}</option>
                ))}
              </select>
            </div>
          </div>

          {comparisonLoading ? (
            <div className="border border-border rounded-lg bg-card p-6 text-sm text-muted-foreground">
              Loading…
            </div>
          ) : comparison && comparison.categories.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
              {comparison.categories.slice(0, 10).map((cat) => (
                <div key={cat.categoryId ?? cat.name} className="border border-border rounded-lg bg-card p-6">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-2xl">{cat.type === 'INCOME' ? '💰' : '💳'}</span>
                    <h4 className="text-base font-semibold text-foreground truncate" title={cat.name}>{cat.name}</h4>
                  </div>
                  <p className={`text-2xl font-bold ${cat.type === 'INCOME' ? 'text-income' : 'text-expense'}`}>
                    {formatCurrency(Math.abs(cat.current))}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Last month: {formatCurrency(Math.abs(cat.previous))}
                  </p>
                  <div className="mt-2">
                    {renderChangeBadge(cat.changePct)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="border border-border rounded-lg bg-card p-6 text-sm text-muted-foreground">
              No activity this month for this account.
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Quick Actions */}
        <div className="border border-border rounded-lg bg-card p-6">
          <h3 className="text-xl font-semibold text-foreground mb-4">Quick Actions</h3>
          <div className="space-y-3">
            <Link
              href="/categories"
              className="flex items-center gap-3 p-3 rounded-lg bg-muted hover:opacity-80 transition-colors text-foreground"
            >
              <span className="text-xl">📁</span>
              <span>Manage Categories</span>
              <span className="ml-auto text-muted-foreground">→</span>
            </Link>
            <Link
              href="/entries"
              className="flex items-center gap-3 p-3 rounded-lg bg-muted hover:opacity-80 transition-colors text-foreground"
            >
              <span className="text-xl">💰</span>
              <span>Add Entry</span>
              <span className="ml-auto text-muted-foreground">→</span>
            </Link>
            <Link
              href="/reports"
              className="flex items-center gap-3 p-3 rounded-lg bg-muted hover:opacity-80 transition-colors text-foreground"
            >
              <span className="text-xl">📊</span>
              <span>View Reports</span>
              <span className="ml-auto text-muted-foreground">→</span>
            </Link>
          </div>
        </div>

        {/* Recent Activity */}
        <div className="border border-border rounded-lg bg-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xl font-semibold text-foreground">Recent Activity</h3>
            <Link
              href="/entries"
              className="text-brand hover:opacity-80 text-sm"
            >
              View All
            </Link>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="text-center py-8">
              <span className="text-4xl mb-4 block">📝</span>
              <p className="text-muted-foreground mb-4">No entries for this period</p>
              <Link
                href="/entries"
                className="inline-flex items-center px-4 py-2 bg-brand hover:opacity-90 text-brand-foreground rounded-lg font-medium transition-colors"
              >
                Add First Entry
              </Link>
            </div>
          ) : (
            <div>
              {recentTransactions.map((transaction) => (
                <div key={transaction.id} className="flex items-center gap-3 py-3 border-b border-border last:border-0">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${transaction.category.type === 'INCOME' ? 'bg-income' : 'bg-expense'}`} />
                  <div className="flex-1">
                    <p className="text-foreground text-sm font-semibold">{transaction.note || transaction.category.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {transaction.category.name} • {formatDate(transaction.date)}
                    </p>
                  </div>
                  <span className={`font-medium ${transaction.category.type === 'INCOME' ? 'text-income' : 'text-expense'}`}>
                    {transaction.category.type === 'INCOME' ? '+' : '-'}
                    {formatCurrency(Math.abs(transaction.amount))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
