'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { format, startOfMonth, endOfMonth, startOfYear, endOfYear, parseISO, subMonths, eachMonthOfInterval } from 'date-fns';
import { authFetch } from '@/lib/api';
import InsightsPanel from '@/components/InsightsPanel';
import { chartColor } from '@/components/ui/charts';

interface Transaction {
  id: string;
  amount: number;
  note: string;
  date: string;
  categoryId: string;
  category: {
    id: string;
    name: string;
    type: 'INCOME' | 'EXPENSE';
  };
  createdAt: string;
  updatedAt: string;
}

interface Category {
  id: string;
  name: string;
  type: 'INCOME' | 'EXPENSE';
  createdAt: string;
  updatedAt: string;
}

interface MonthlyData {
  month: string;
  income: number;
  expense: number;
  net: number;
}

interface CategoryData {
  categoryId: string;
  name: string;
  value: number;
  type: 'INCOME' | 'EXPENSE';
  color: string;
}

interface DateRange {
  startDate: string;
  endDate: string;
}

interface TrendPoint {
  month: number;
  label: string;
  total: number;
  count: number;
}

interface TrendData {
  categoryName: string | null;
  categoryType: 'INCOME' | 'EXPENSE' | null;
  year: number;
  points: TrendPoint[];
}

const CURRENT_YEAR = new Date().getFullYear();

const EXPENSE_COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => chartColor(i - 1));
const INCOME_COLORS = [4, 3, 8, 1, 5].map((i) => chartColor(i - 1));
const YEAR_COLORS = [1, 3, 5, 7, 2].map((i) => chartColor(i - 1));

export default function ReportsPage() {
  const router = useRouter();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState<DateRange>({
    startDate: format(startOfMonth(new Date()), 'yyyy-MM-dd'),
    endDate: format(endOfMonth(new Date()), 'yyyy-MM-dd')
  });
  const [selectedPeriod, setSelectedPeriod] = useState<'month' | 'quarter' | 'year' | 'custom'>('month');

  // --- Per-category trend explorer (filters + line chart) ---
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [trendYear, setTrendYear] = useState<number>(CURRENT_YEAR);
  const [trendType, setTrendType] = useState<'ALL' | 'INCOME' | 'EXPENSE'>('ALL');
  const [trendCategoryId, setTrendCategoryId] = useState<string>('');
  const [trendData, setTrendData] = useState<TrendData | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);
  // Compare a category across years (e.g. Bag 2026 vs 2025 vs 2024).
  const [compareCategoryId, setCompareCategoryId] = useState<string>('');
  const [compareData, setCompareData] = useState<{
    categoryName: string | null;
    years: number[];
    byYear: { year: number; total: number }[];
    monthlySeries: Record<string, number | string>[];
  } | null>(null);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [transactionsRes, categoriesRes, summaryRes] = await Promise.all([
        authFetch('/api/entries'),
        authFetch('/api/categories'),
        authFetch('/api/entries/summary')
      ]);

      if (transactionsRes.ok) {
        const transactionsData = await transactionsRes.json();
        setTransactions(transactionsData.data || []);
      }

      if (categoriesRes.ok) {
        const categoriesData = await categoriesRes.json();
        setCategories(categoriesData.data || []);
      }

      if (summaryRes.ok) {
        const summaryData = await summaryRes.json();
        const years = summaryData?.data?.availableYears;
        if (Array.isArray(years) && years.length > 0) {
          setAvailableYears(years);
        }
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  };

  // Fetch the monthly trend whenever a category (and/or year) is chosen.
  useEffect(() => {
    if (!trendCategoryId) {
      setTrendData(null);
      return;
    }

    let cancelled = false;
    const fetchTrend = async () => {
      setTrendLoading(true);
      try {
        const res = await authFetch(`/api/entries/trend?categoryId=${trendCategoryId}&year=${trendYear}`);
        if (res.ok) {
          const json = await res.json();
          if (!cancelled && json.success) {
            setTrendData(json.data);
          }
        }
      } catch (error) {
        console.error('Error fetching trend:', error);
      } finally {
        if (!cancelled) setTrendLoading(false);
      }
    };

    fetchTrend();
    return () => {
      cancelled = true;
    };
  }, [trendCategoryId, trendYear]);

  // Fetch the multi-year comparison for the chosen category.
  useEffect(() => {
    if (!compareCategoryId) {
      setCompareData(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await authFetch(`/api/entries/category-yearly?categoryId=${compareCategoryId}`);
        const json = await res.json();
        if (!cancelled) setCompareData(json?.success ? json.data : null);
      } catch {
        if (!cancelled) setCompareData(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [compareCategoryId]);

  // Years to offer: from summary data, else fall back to the last 5 years.
  const trendYearOptions = availableYears.length > 0
    ? Array.from(new Set([CURRENT_YEAR, ...availableYears])).sort((a, b) => b - a)
    : Array.from({ length: 5 }, (_, i) => CURRENT_YEAR - i);

  // Categories available for the current type filter.
  const filteredCategoryOptions = categories.filter(
    (c) => trendType === 'ALL' || c.type === trendType
  );

  const setPredefinedPeriod = (period: 'month' | 'quarter' | 'year') => {
    const now = new Date();
    let start: Date, end: Date;

    switch (period) {
      case 'month':
        start = startOfMonth(now);
        end = endOfMonth(now);
        break;
      case 'quarter':
        const quarterStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
        start = quarterStart;
        end = new Date(quarterStart.getFullYear(), quarterStart.getMonth() + 3, 0);
        break;
      case 'year':
        start = startOfYear(now);
        end = endOfYear(now);
        break;
      default:
        return;
    }

    setSelectedPeriod(period);
    setDateRange({
      startDate: format(start, 'yyyy-MM-dd'),
      endDate: format(end, 'yyyy-MM-dd')
    });
  };

  const filteredTransactions = transactions.filter(transaction => {
    const transactionDate = new Date(transaction.date);
    const start = new Date(dateRange.startDate);
    const end = new Date(dateRange.endDate);
    return transactionDate >= start && transactionDate <= end;
  });

  // Calculate summary statistics
  const summary = filteredTransactions.reduce((acc, transaction) => {
    if (transaction.category.type === 'INCOME') {
      acc.totalIncome += transaction.amount;
    } else {
      acc.totalExpense += transaction.amount;
    }
    return acc;
  }, { totalIncome: 0, totalExpense: 0 });

  const netAmount = summary.totalIncome - summary.totalExpense;

  // Generate monthly trend data for the last 12 months
  const generateMonthlyData = (): MonthlyData[] => {
    const months = eachMonthOfInterval({
      start: subMonths(new Date(), 11),
      end: new Date()
    });

    return months.map(month => {
      const monthStart = startOfMonth(month);
      const monthEnd = endOfMonth(month);
      
      const monthTransactions = transactions.filter(transaction => {
        const transactionDate = new Date(transaction.date);
        return transactionDate >= monthStart && transactionDate <= monthEnd;
      });

      const income = monthTransactions
        .filter(t => t.category.type === 'INCOME')
        .reduce((sum, t) => sum + t.amount, 0);
      
      const expense = monthTransactions
        .filter(t => t.category.type === 'EXPENSE')
        .reduce((sum, t) => sum + t.amount, 0);

      return {
        month: format(month, 'MMM yyyy'),
        income: income / 1000, // Convert to thousands for better readability
        expense: expense / 1000,
        net: (income - expense) / 1000
      };
    });
  };

  // Generate category breakdown data
  const generateCategoryData = (): CategoryData[] => {
    const categoryTotals = filteredTransactions.reduce((acc, transaction) => {
      const categoryName = transaction.category.name;
      const type = transaction.category.type;
      const categoryId = transaction.categoryId ?? transaction.category?.id ?? '';

      if (!acc[categoryName]) {
        acc[categoryName] = { total: 0, type, categoryId };
      }
      acc[categoryName].total += transaction.amount;

      return acc;
    }, {} as Record<string, { total: number; type: 'INCOME' | 'EXPENSE'; categoryId: string }>);

    return Object.entries(categoryTotals)
      .map(([name, data], index) => ({
        categoryId: data.categoryId,
        name,
        value: Math.round(data.total),
        type: data.type,
        color: data.type === 'EXPENSE' ? EXPENSE_COLORS[index % EXPENSE_COLORS.length] : INCOME_COLORS[index % INCOME_COLORS.length]
      }))
      .sort((a, b) => b.value - a.value);
  };

  const monthlyData = generateMonthlyData();
  const categoryData = generateCategoryData();
  const expenseData = categoryData.filter(c => c.type === 'EXPENSE');
  const incomeData = categoryData.filter(c => c.type === 'INCOME');

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  const formatCurrencyK = (value: number) => {
    return `₦${value}K`;
  };

  // Compact ₦ label for axes (e.g. ₦12k, ₦1.5m).
  const formatCurrencyShort = (value: number) => {
    if (Math.abs(value) >= 1_000_000) return `₦${(value / 1_000_000).toFixed(1)}m`;
    if (Math.abs(value) >= 1_000) return `₦${Math.round(value / 1_000)}k`;
    return `₦${value}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-foreground mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading reports...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="container mx-auto px-6 py-8 max-w-7xl">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2 text-foreground">Insights</h1>
          <p className="eyebrow">Where your money went, and how it moved</p>
        </div>

        {/* Date Range Filter */}
        <div className="mb-8 bg-card border border-border rounded-lg p-6">
          <h2 className="text-xl font-semibold mb-4 text-foreground">📅 Time Period</h2>
          
          <div className="flex flex-wrap gap-4 mb-4">
            <button
              onClick={() => setPredefinedPeriod('month')}
              className={`px-4 py-2 rounded-lg transition-colors ${
                selectedPeriod === 'month'
                  ? 'bg-brand text-brand-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-accent'
              }`}
            >
              This Month
            </button>
            <button
              onClick={() => setPredefinedPeriod('quarter')}
              className={`px-4 py-2 rounded-lg transition-colors ${
                selectedPeriod === 'quarter'
                  ? 'bg-brand text-brand-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-accent'
              }`}
            >
              This Quarter
            </button>
            <button
              onClick={() => setPredefinedPeriod('year')}
              className={`px-4 py-2 rounded-lg transition-colors ${
                selectedPeriod === 'year'
                  ? 'bg-brand text-brand-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-accent'
              }`}
            >
              This Year
            </button>
          </div>

          <div className="flex flex-wrap gap-4">
            <div>
              <label className="block text-sm text-muted-foreground mb-1">Start Date</label>
              <input
                type="date"
                value={dateRange.startDate}
                onChange={(e) => {
                  setSelectedPeriod('custom');
                  setDateRange({ ...dateRange, startDate: e.target.value });
                }}
                className="bg-input border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-brand"
              />
            </div>
            <div>
              <label className="block text-sm text-muted-foreground mb-1">End Date</label>
              <input
                type="date"
                value={dateRange.endDate}
                onChange={(e) => {
                  setSelectedPeriod('custom');
                  setDateRange({ ...dateRange, endDate: e.target.value });
                }}
                className="bg-input border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-brand"
              />
            </div>
          </div>
        </div>

        {/* Insights: dial, category movement, priciest day, small spends */}
        <InsightsPanel
          transactions={transactions}
          startDate={dateRange.startDate}
          endDate={dateRange.endDate}
          formatCurrency={formatCurrency}
        />

        {/* Charts Section */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 mb-8">
          {/* Monthly Trend */}
          <div className="bg-card border border-border rounded-lg p-6">
            <h3 className="text-xl font-semibold mb-4 text-foreground">📈 Monthly Trend (Last 12 Months)</h3>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-track)" />
                  <XAxis dataKey="month" stroke="var(--muted-foreground)" />
                  <YAxis stroke="var(--muted-foreground)" tickFormatter={formatCurrencyK} />
                  <Tooltip 
                    formatter={(value: number) => formatCurrency(value * 1000)}
                    labelStyle={{ color: '#000' }}
                    contentStyle={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', color: 'var(--foreground)' }}
                  />
                  <Legend />
                  <Line isAnimationActive={false} type="monotone" dataKey="income" stroke="var(--income)" strokeWidth={3} name="Income" />
                  <Line isAnimationActive={false} type="monotone" dataKey="expense" stroke="var(--expense)" strokeWidth={3} name="Expenses" />
                  <Line isAnimationActive={false} type="monotone" dataKey="net" stroke="var(--brand)" strokeWidth={3} name="Net" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Income vs Expenses Bar Chart */}
          <div className="bg-card border border-border rounded-lg p-6">
            <h3 className="text-xl font-semibold mb-4 text-foreground">💊 Income vs Expenses (Last 12 Months)</h3>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-track)" />
                  <XAxis dataKey="month" stroke="var(--muted-foreground)" />
                  <YAxis stroke="var(--muted-foreground)" tickFormatter={formatCurrencyK} />
                  <Tooltip 
                    formatter={(value: number) => formatCurrency(value * 1000)}
                    labelStyle={{ color: '#000' }}
                    contentStyle={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', color: 'var(--foreground)' }}
                  />
                  <Legend />
                  <Bar isAnimationActive={false} dataKey="income" fill="var(--income)" name="Income" />
                  <Bar isAnimationActive={false} dataKey="expense" fill="var(--expense)" name="Expenses" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Pie Charts for Categories */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 mb-8">
          {/* Expense Categories */}
          {expenseData.length > 0 && (
            <div className="bg-card border border-border rounded-lg p-6">
              <h3 className="text-xl font-semibold mb-4 text-foreground">💳 Expense Categories</h3>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie isAnimationActive={false}
                      data={expenseData}
                      cx="50%"
                      cy="50%"
                      labelLine={false}
                      label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                      outerRadius={80}
                      fill="var(--chart-1)"
                      dataKey="value"
                    >
                      {expenseData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: number) => formatCurrency(value)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Income Categories */}
          {incomeData.length > 0 && (
            <div className="bg-card border border-border rounded-lg p-6">
              <h3 className="text-xl font-semibold mb-4 text-foreground">💰 Income Categories</h3>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie isAnimationActive={false}
                      data={incomeData}
                      cx="50%"
                      cy="50%"
                      labelLine={false}
                      label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                      outerRadius={80}
                      fill="var(--chart-1)"
                      dataKey="value"
                    >
                      {incomeData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: number) => formatCurrency(value)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>

        {/* Detailed Tables */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
          {/* Category Breakdown Table */}
          <div className="bg-card border border-border rounded-lg p-6">
            <h3 className="text-xl font-semibold mb-4 text-foreground">📊 Category Breakdown</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-2 text-muted-foreground">Category</th>
                    <th className="text-left py-2 text-muted-foreground">Type</th>
                    <th className="text-right py-2 text-muted-foreground">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryData.map((category, index) => {
                    const openEntries = () => {
                      if (!category.categoryId) return;
                      const p = new URLSearchParams({ categoryId: category.categoryId });
                      // Carry the period across as year/month where it maps cleanly
                      // (the entries list filters by year/month, not arbitrary ranges).
                      const y = dateRange.startDate.slice(0, 4);
                      const sameYear = dateRange.endDate.slice(0, 4) === y;
                      const sameMonth = sameYear && dateRange.endDate.slice(5, 7) === dateRange.startDate.slice(5, 7);
                      if (sameYear) p.append('year', y);
                      if (sameMonth) p.append('month', dateRange.startDate.slice(5, 7));
                      router.push(`/entries?${p.toString()}`);
                    };
                    return (
                      <tr
                        key={index}
                        onClick={openEntries}
                        className={`border-b border-border ${category.categoryId ? 'cursor-pointer hover:bg-accent/40' : ''}`}
                        title={category.categoryId ? 'View entries in this category' : undefined}
                      >
                        <td className="py-2 text-foreground">
                          {category.name}
                          {category.categoryId ? <span className="ml-2 text-xs text-muted-foreground">→</span> : null}
                        </td>
                        <td className="py-2">
                          <span className={`px-2 py-1 rounded text-xs ${
                            category.type === 'INCOME'
                              ? 'bg-income/15 text-income'
                              : 'bg-expense/15 text-expense'
                          }`}>
                            {category.type}
                          </span>
                        </td>
                        <td className="py-2 text-right text-foreground">{formatCurrency(category.value)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Transactions Table */}
          <div className="bg-card border border-border rounded-lg p-6">
            <h3 className="text-xl font-semibold mb-4 text-foreground">🕐 Recent Transactions</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-2 text-muted-foreground">Date</th>
                    <th className="text-left py-2 text-muted-foreground">Note</th>
                    <th className="text-right py-2 text-muted-foreground">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions
                    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                    .slice(0, 10)
                    .map((transaction) => (
                      <tr key={transaction.id} className="border-b border-border">
                        <td className="py-2 text-muted-foreground">{format(new Date(transaction.date), 'MMM dd')}</td>
                        <td className="py-2 text-foreground truncate max-w-0" title={transaction.note}>
                          {transaction.note}
                        </td>
                        <td className={`py-2 text-right ${
                          transaction.category.type === 'INCOME' ? 'text-income' : 'text-expense'
                        }`}>
                          {transaction.category.type === 'INCOME' ? '+' : '-'}{formatCurrency(transaction.amount)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        {/* Category Trend Explorer */}
        <div className="mb-8 bg-card border border-border rounded-lg p-6">
          <h2 className="text-xl font-semibold mb-4 text-foreground">📉 Category Trend</h2>

          {/* Filter row */}
          <div className="flex flex-wrap gap-4 mb-6">
            <div>
              <label className="block text-sm text-muted-foreground mb-1">Year</label>
              <select
                value={trendYear}
                onChange={(e) => setTrendYear(parseInt(e.target.value, 10))}
                className="bg-input border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-brand"
              >
                {trendYearOptions.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm text-muted-foreground mb-1">Category type</label>
              <select
                value={trendType}
                onChange={(e) => {
                  setTrendType(e.target.value as 'ALL' | 'INCOME' | 'EXPENSE');
                  // Reset the category selection when the type changes.
                  setTrendCategoryId('');
                }}
                className="bg-input border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-brand"
              >
                <option value="ALL">All</option>
                <option value="INCOME">Income</option>
                <option value="EXPENSE">Expense</option>
              </select>
            </div>

            <div>
              <label className="block text-sm text-muted-foreground mb-1">Category</label>
              <select
                value={trendCategoryId}
                onChange={(e) => setTrendCategoryId(e.target.value)}
                className="bg-input border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-brand"
              >
                <option value="">Select a category</option>
                {filteredCategoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Chart / empty state */}
          {!trendCategoryId ? (
            <div className="h-80 flex items-center justify-center text-center">
              <div>
                <span className="text-4xl mb-3 block">🔍</span>
                <p className="text-muted-foreground">Select a category to see its monthly trend.</p>
              </div>
            </div>
          ) : trendLoading ? (
            <div className="h-80 flex items-center justify-center">
              <p className="text-muted-foreground">Loading trend...</p>
            </div>
          ) : trendData ? (
            <div>
              <h3 className="text-lg font-medium mb-4 text-foreground">
                {trendData.categoryName ?? 'Category'} — {trendData.year}
              </h3>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData.points}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-track)" />
                    <XAxis dataKey="label" stroke="var(--muted-foreground)" />
                    <YAxis stroke="var(--muted-foreground)" tickFormatter={(v: number) => formatCurrencyShort(v)} />
                    <Tooltip
                      formatter={(value: number) => formatCurrency(value)}
                      labelStyle={{ color: '#000' }}
                      contentStyle={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', color: 'var(--foreground)' }}
                    />
                    <Area isAnimationActive={false}
                      type="monotone"
                      dataKey="total"
                      name={trendData.categoryName ?? 'Total'}
                      stroke={trendData.categoryType === 'INCOME' ? 'var(--income)' : 'var(--expense)'}
                      fill={trendData.categoryType === 'INCOME' ? 'var(--income)' : 'var(--expense)'}
                      fillOpacity={0.15}
                      strokeWidth={3}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="h-80 flex items-center justify-center">
              <p className="text-muted-foreground">No trend data available.</p>
            </div>
          )}
        </div>

        {/* Compare a category across years */}
        <div className="mb-8 bg-card border border-border rounded-lg p-6">
          <h2 className="text-xl font-semibold mb-4 text-foreground">📊 Compare across years</h2>
          <div className="flex flex-wrap gap-4 mb-4">
            <div>
              <label className="block text-sm text-muted-foreground mb-1">Category</label>
              <select
                value={compareCategoryId}
                onChange={(e) => setCompareCategoryId(e.target.value)}
                className="px-3 py-2 bg-input border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-brand"
              >
                <option value="">Select a category…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.type})</option>
                ))}
              </select>
            </div>
          </div>

          {!compareCategoryId ? (
            <div className="h-80 flex items-center justify-center">
              <p className="text-muted-foreground">Pick a category to compare year over year.</p>
            </div>
          ) : compareData && compareData.years.length > 0 ? (
            <div>
              <div className="flex flex-wrap gap-4 mb-4">
                {compareData.byYear.map((y) => (
                  <div key={y.year} className="border border-border rounded-lg px-4 py-2">
                    <div className="text-xs text-muted-foreground">{y.year}</div>
                    <div className="text-lg font-semibold text-foreground">{formatCurrency(y.total)}</div>
                  </div>
                ))}
              </div>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={compareData.monthlySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-track)" />
                    <XAxis dataKey="label" />
                    <YAxis />
                    <Tooltip formatter={(v: number) => formatCurrency(v)} />
                    <Legend />
                    {compareData.years.map((yr, i) => (
                      <Line isAnimationActive={false}
                        key={yr}
                        type="monotone"
                        dataKey={String(yr)}
                        name={String(yr)}
                        stroke={YEAR_COLORS[i % YEAR_COLORS.length]}
                        strokeWidth={2}
                        dot={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="h-80 flex items-center justify-center">
              <p className="text-muted-foreground">No data for this category.</p>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
