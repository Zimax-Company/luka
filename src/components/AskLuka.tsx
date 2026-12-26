'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authFetch } from '@/lib/api';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { Category } from '@/types/category';
import { formatAmountInput, parseAmount } from '@/lib/amount';

// "Ask Luka": type or say what came in or went out, check the AI's draft
// entries, save them in one go. Mirrors the mobile QuickAdd screen.
//
// Open it from anywhere with openAskLuka(); one <AskLukaHost/> (mounted in the
// navigation) owns the dialog. After saving it fires ENTRIES_CHANGED so pages
// showing entries can reload.

const OPEN_EVENT = 'luka:ask-open';
export const ENTRIES_CHANGED = 'luka:entries-changed';

export function openAskLuka() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const EXAMPLES = ['Lunch 3,500 and taxi 2k', 'Got paid 150k salary', 'Fuel 15k yesterday'];

interface AiDraft {
  type: 'INCOME' | 'EXPENSE';
  amount: number;
  note: string;
  date: string;
  categoryId: string | null;
  categoryName: string | null;
}
interface Draft extends AiDraft {
  key: string;
  amountText: string;
}

// Browser speech recognition (Chrome, Edge, Safari). Not in the TS DOM lib.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Recognition = any;
function getRecognitionCtor(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function explain(status: number | null, message?: string): string {
  if (status === 429) return 'You’ve used today’s AI quick-adds. Use the entry form instead.';
  if (status === 503) return 'AI isn’t set up on the server yet.';
  if (status === null) return 'Couldn’t reach Luka. Check your connection.';
  return message || 'Couldn’t understand that. Try again or use the entry form.';
}

function SparkIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3.5c.6 4.4 2.1 5.9 6.5 6.5-4.4.6-5.9 2.1-6.5 6.5-.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.5zM18.5 15.5c.3 1.8.9 2.4 2.5 2.7-1.6.3-2.2.9-2.5 2.6-.3-1.7-.9-2.3-2.5-2.6 1.6-.3 2.2-.9 2.5-2.7z" />
    </svg>
  );
}

export function MicIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3.5a3 3 0 0 1 3 3V12a3 3 0 0 1-6 0V6.5a3 3 0 0 1 3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
    </svg>
  );
}

export { SparkIcon };

const money = (n: number) =>
  '₦' + Math.abs(n).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function AskLukaHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);
  if (!open) return null;
  return <AskLukaDialog onClose={() => setOpen(false)} />;
}

function AskLukaDialog({ onClose }: { onClose: () => void }) {
  const { activeAccountId, accounts: allAccounts } = useActiveAccount();
  // Business accounts use orders and costs, not entries.
  const accounts = useMemo(() => allAccounts.filter(a => a.mode !== 'BUSINESS'), [allAccounts]);
  const [accountId, setAccountId] = useState<string>(activeAccountId ?? accounts[0]?.id ?? '');
  const [categories, setCategories] = useState<Category[]>([]);
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const recRef = useRef<Recognition>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const RecognitionCtor = useMemo(getRecognitionCtor, []);

  useEffect(() => {
    authFetch('/api/categories')
      .then(r => r.json())
      .then(d => d.success && setCategories(d.data))
      .catch(() => {});
    inputRef.current?.focus();
  }, []);

  // Escape closes; stop listening when the dialog goes away.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      recRef.current?.abort?.();
    };
  }, [onClose, saving]);

  const accountCats = useMemo(() => categories.filter(c => c.accountId === accountId), [categories, accountId]);

  const read = useCallback(
    async (input?: string) => {
      const t = (input ?? text).trim();
      if (!t || !accountId) return;
      setReading(true);
      setError(null);
      setNotice(null);
      setShowErrors(false);
      try {
        const res = await authFetch('/api/ai/quick-add', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: t, accountId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(explain(res.status, data?.error));
          return;
        }
        const entries: AiDraft[] = data?.data?.entries ?? [];
        if (!entries.length) {
          setNotice('I couldn’t find an amount in that. Try “lunch 3,500”.');
          setDrafts(null);
          return;
        }
        setDrafts(
          entries.map((e, i) => ({
            ...e,
            key: `${Date.now()}-${i}`,
            amountText: formatAmountInput(String(e.amount)),
          })),
        );
      } catch {
        setError(explain(null));
      } finally {
        setReading(false);
      }
    },
    [text, accountId],
  );

  const listen = () => {
    if (!RecognitionCtor) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new RecognitionCtor();
    recRef.current = rec;
    rec.lang = 'en-NG';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (e: Recognition) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      setText((finalText + interim).trim());
    };
    rec.onerror = (e: Recognition) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Microphone access is blocked. Allow it in your browser to speak.');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        setError('Voice input didn’t work. Try typing instead.');
      }
    };
    rec.onend = () => {
      setListening(false);
      const heard = finalText.trim();
      if (heard) read(heard);
    };
    setError(null);
    setListening(true);
    rec.start();
  };

  const update = (key: string, patch: Partial<Draft>) =>
    setDrafts(prev => prev?.map(d => (d.key === key ? { ...d, ...patch } : d)) ?? null);
  const remove = (key: string) =>
    setDrafts(prev => {
      const next = prev?.filter(d => d.key !== key) ?? null;
      return next && next.length ? next : null;
    });

  const saveAll = async () => {
    if (!drafts || !accountId) return;
    if (drafts.some(d => !d.categoryId || !(parseAmount(d.amountText) > 0))) {
      setShowErrors(true);
      setError('Pick a category and amount for each entry.');
      return;
    }
    setSaving(true);
    setError(null);
    let saved = 0;
    try {
      for (const d of drafts) {
        const res = await authFetch('/api/entries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountId,
            date: d.date,
            note: d.note.trim(),
            categoryId: d.categoryId,
            amount: parseAmount(d.amountText),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data?.error || 'Save failed');
        saved++;
      }
      window.dispatchEvent(new Event(ENTRIES_CHANGED));
      onClose();
    } catch (e) {
      // Keep the ones that didn't save so nothing is lost.
      setDrafts(prev => prev?.slice(saved) ?? null);
      if (saved) window.dispatchEvent(new Event(ENTRIES_CHANGED));
      setError(`Saved ${saved}, then failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const total = (drafts ?? []).reduce(
    (s, d) => s + (d.type === 'EXPENSE' ? -1 : 1) * (parseAmount(d.amountText) || 0),
    0,
  );
  const busy = reading || saving;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm sm:pt-[8vh]"
      onMouseDown={e => e.target === e.currentTarget && !saving && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Ask Luka">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand/15 text-brand">
              <SparkIcon />
            </span>
            <div>
              <h2 className="text-lg font-bold text-foreground">Ask Luka</h2>
              <p className="text-sm text-muted-foreground">What came in or went out?</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={saving}
            className="rounded-md p-2 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Close">
            ✕
          </button>
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto px-6 py-5">
          <div className="rounded-xl border border-border bg-background p-4 focus-within:ring-2 focus-within:ring-ring">
            <textarea
              ref={inputRef}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  read();
                }
              }}
              rows={2}
              maxLength={600}
              disabled={reading}
              placeholder={listening ? 'Listening…' : 'e.g. Lunch 3,500 and taxi 2k yesterday'}
              className="w-full resize-none bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground"
            />
            <div className="mt-2 flex items-center justify-end gap-3">
              {RecognitionCtor ? (
                <button
                  type="button"
                  onClick={listen}
                  disabled={reading}
                  aria-label={listening ? 'Stop listening' : 'Speak'}
                  className={`flex h-11 w-11 items-center justify-center rounded-full bg-brand text-brand-foreground transition-opacity hover:opacity-90 disabled:opacity-40 ${
                    listening ? 'animate-pulse ring-4 ring-brand/30' : ''
                  }`}>
                  <MicIcon />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => read()}
                disabled={!text.trim() || reading || !accountId}
                className="h-11 min-w-[7rem] rounded-full bg-foreground px-6 text-sm font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-40">
                {reading ? 'Reading…' : 'Read it'}
              </button>
            </div>
          </div>

          {error ? (
            <p className="rounded-lg bg-expense/10 px-3 py-2 text-sm text-expense" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}

          {!drafts ? (
            <div className="flex flex-wrap justify-center gap-2">
              {EXAMPLES.map(ex => (
                <button
                  key={ex}
                  onClick={() => {
                    setText(ex);
                    inputRef.current?.focus();
                  }}
                  className="rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                  {ex}
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="flex items-baseline justify-between">
                <span className="eyebrow text-muted-foreground">
                  {drafts.length} {drafts.length === 1 ? 'entry' : 'entries'} to save
                </span>
                <span className={`font-semibold ${total >= 0 ? 'text-income' : 'text-foreground'}`}>
                  {total >= 0 ? '+' : '-'}
                  {money(total)}
                </span>
              </div>

              {drafts.map(d => {
                const isIncome = d.type === 'INCOME';
                const options = accountCats.filter(c => c.type === d.type);
                const missingCat = showErrors && !d.categoryId;
                return (
                  <div key={d.key} className="rounded-xl border border-border bg-background p-4">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          update(d.key, { type: isIncome ? 'EXPENSE' : 'INCOME', categoryId: null, categoryName: null })
                        }
                        title="Switch between income and expense"
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          isIncome ? 'bg-income/15 text-income' : 'bg-expense/15 text-expense'
                        }`}>
                        {isIncome ? 'Income' : 'Expense'} ⇄
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(d.key)}
                        aria-label="Remove entry"
                        className="p-1 text-muted-foreground hover:text-foreground">
                        ✕
                      </button>
                    </div>
                    <div className="mt-2 flex items-center">
                      <span className="mr-1 text-2xl font-semibold text-muted-foreground">₦</span>
                      <input
                        value={d.amountText}
                        onChange={e => update(d.key, { amountText: formatAmountInput(e.target.value) })}
                        inputMode="decimal"
                        aria-label="Amount"
                        className="w-full bg-transparent text-3xl font-bold text-foreground outline-none"
                      />
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <label className="text-xs text-muted-foreground sm:col-span-3">
                        Note
                        <input
                          value={d.note}
                          onChange={e => update(d.key, { note: e.target.value })}
                          placeholder="Add a note"
                          className="mt-1 h-10 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                        />
                      </label>
                      <label className="text-xs text-muted-foreground sm:col-span-2">
                        Category {missingCat ? <span className="text-expense">· required</span> : null}
                        <select
                          value={d.categoryId ?? ''}
                          onChange={e => {
                            const id = e.target.value || null;
                            update(d.key, { categoryId: id, categoryName: options.find(o => o.id === id)?.name ?? null });
                          }}
                          className={`mt-1 h-10 w-full rounded-md border bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring ${
                            missingCat ? 'border-expense' : 'border-input'
                          }`}>
                          <option value="">
                            {options.length ? 'Choose…' : `No ${isIncome ? 'income' : 'expense'} categories`}
                          </option>
                          {options.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Date
                        <input
                          type="date"
                          value={d.date}
                          onChange={e => update(d.key, { date: e.target.value })}
                          className="mt-1 h-10 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {accounts.length > 1 ? (
            <label className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
              Account
              <select
                value={accountId}
                onChange={e => {
                  setAccountId(e.target.value);
                  setDrafts(prev => prev?.map(d => ({ ...d, categoryId: null, categoryName: null })) ?? null);
                }}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none">
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        {drafts ? (
          <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
            <button
              onClick={() => setDrafts(null)}
              disabled={busy}
              className="text-sm font-medium text-muted-foreground hover:text-foreground">
              Start over
            </button>
            <button
              onClick={saveAll}
              disabled={busy}
              className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-brand-foreground shadow-[0_4px_14px_-4px_var(--brand)] transition-opacity hover:opacity-90 disabled:opacity-50">
              {saving ? 'Saving…' : `Save ${drafts.length} ${drafts.length === 1 ? 'entry' : 'entries'}`}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
