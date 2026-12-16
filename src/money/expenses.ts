import { useLiveQuery } from 'dexie-react-hooks';
import { db, getMeta, setMeta } from '../db/db';
import { addTombstones, markUnsent, setSharedMeta } from '../trip/store';
import { CATEGORY_LABELS, Expense, ExpenseCategory, ForWhom, forWhomOf, MONEY_META, type Travellers } from './schema';

export { CATEGORY_LABELS, Expense, ExpenseCategory, ForWhom, forWhomOf, type Travellers } from './schema';

// Expenses, budgets and the two names travel with the trip share (see trip/share.ts),
// so every change here counts as an edit to send to a travel companion.

export type ExpenseInput = Omit<Expense, 'id' | 'createdAt' | 'updatedAt'>;

export async function saveExpense(input: ExpenseInput, id?: string): Promise<string> {
  const now = new Date().toISOString();
  const existing = id ? await db.expenses.get(id) : undefined;
  const row = Expense.parse({ ...input, id: id ?? crypto.randomUUID(), createdAt: existing?.createdAt ?? now, updatedAt: now });
  await db.expenses.put(row);
  await markUnsent();
  return row.id;
}

export async function deleteExpense(id: string): Promise<void> {
  await db.expenses.delete(id);
  await addTombstones([`expense:${id}`]);
  await markUnsent();
}

/** The latest date first; on the same date, the one added last first. */
export function useExpenses(): Expense[] | undefined {
  return useLiveQuery(async () => (await db.expenses.toArray()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)), []);
}

// --- Travellers -----------------------------------------------------------------

export async function getTravellers(): Promise<Travellers> {
  return { a: '', b: '', ...((await getMeta(MONEY_META.travellers)) as Partial<Travellers> | undefined) };
}

export function useTravellers(): Travellers | undefined {
  return useLiveQuery(getTravellers, []);
}

export async function setTravellers(t: Pick<Travellers, 'a' | 'b'>): Promise<void> {
  await setMeta(MONEY_META.travellers, { a: t.a.trim(), b: t.b.trim(), updatedAt: new Date().toISOString() });
  await markUnsent();
}

export function whoLabel(w: ForWhom, t: Travellers | undefined): string {
  if (w === 'both') return 'Samen';
  return t?.[w] || (w === 'a' ? 'Traveller 1' : 'Traveller 2');
}

// --- Budgets --------------------------------------------------------------------

/** Daily budget in EUR per country. */
export type Budgets = Record<string, number>;

export async function getBudgets(): Promise<Budgets> {
  return ((await getMeta(MONEY_META.budgets)) as Budgets | undefined) ?? {};
}

export function useBudgets(): Budgets | undefined {
  return useLiveQuery(getBudgets, []);
}

export async function setBudget(country: string, eurPerDay: number | null): Promise<void> {
  const next = { ...(await getBudgets()) };
  if (eurPerDay === null) delete next[country];
  else next[country] = eurPerDay;
  await setMeta(MONEY_META.budgets, next);
  await setMeta(MONEY_META.budgetsUpdatedAt, new Date().toISOString());
  await markUnsent();
}

// --- Food & drink budget a day, per country (shared with the trip) --------------------

const FOOD_BUDGETS = 'foodBudgets';

export function useFoodBudgets(): Budgets {
  return useLiveQuery(async () => ((await getMeta(FOOD_BUDGETS)) as Budgets | undefined) ?? {}, []) ?? {};
}

export async function setFoodBudget(country: string, eurPerDay: number | null): Promise<void> {
  const next = { ...(((await getMeta(FOOD_BUDGETS)) as Budgets | undefined) ?? {}) };
  if (eurPerDay === null) delete next[country];
  else next[country] = eurPerDay;
  await setSharedMeta(FOOD_BUDGETS, next);
}

// --- Totals ---------------------------------------------------------------------

/** The EUR value: fixed at entry, or with today's rate for older entries saved without one. */
export function eurOf(e: Pick<Expense, 'eur' | 'amount' | 'currency'>, rate: (c: string) => number | undefined): number | undefined {
  if (e.eur !== undefined) return e.eur;
  const r = rate(e.currency);
  return r ? e.amount / r : undefined;
}

export interface CountrySummary {
  country: string;
  total: number;
  /** Days in the country so far (or the planned days, before you get there). */
  days: number;
  perDay: number;
  budget?: number;
  byCategory: Partial<Record<ExpenseCategory, number>>;
  /** Expenses without a known EUR value (no rate for that currency). */
  unknown: number;
}

/**
 * Totals per country. `daysIn(country)` gives the days spent there so far, so
 * the average per day can be compared with the budget.
 */
export function summarise(
  expenses: Expense[],
  rate: (c: string) => number | undefined,
  daysIn: (country: string) => number,
  budgets: Budgets,
): { total: number; countries: CountrySummary[]; unknown: number; byWho: Record<ForWhom, number> } {
  const map = new Map<string, CountrySummary>();
  let total = 0;
  let unknown = 0;
  const byWho: Record<ForWhom, number> = { both: 0, a: 0, b: 0 };
  for (const e of expenses) {
    const s = map.get(e.country) ?? { country: e.country, total: 0, days: 0, perDay: 0, byCategory: {}, unknown: 0 };
    const eur = eurOf(e, rate);
    if (eur === undefined) {
      s.unknown++;
      unknown++;
    } else {
      s.total += eur;
      total += eur;
      byWho[forWhomOf(e)] += eur;
      s.byCategory[e.category] = (s.byCategory[e.category] ?? 0) + eur;
    }
    map.set(e.country, s);
  }
  for (const [country, budget] of Object.entries(budgets)) {
    if (!map.has(country)) map.set(country, { country, total: 0, days: 0, perDay: 0, byCategory: {}, unknown: 0 });
    map.get(country)!.budget = budget;
  }
  for (const s of map.values()) {
    s.days = Math.max(1, daysIn(s.country));
    s.perDay = s.total / s.days;
  }
  return { total, unknown, byWho, countries: [...map.values()].sort((a, b) => b.total - a.total) };
}

export function spentOn(expenses: Expense[], date: string, rate: (c: string) => number | undefined): number {
  return expenses.filter((e) => e.date === date).reduce((sum, e) => sum + (eurOf(e, rate) ?? 0), 0);
}

/** What expenses add up to per date, in EUR, the latest date first. */
export function spentPerDay(expenses: Expense[], rate: (c: string) => number | undefined): [string, number][] {
  const by = new Map<string, number>();
  for (const e of expenses) by.set(e.date, (by.get(e.date) ?? 0) + (eurOf(e, rate) ?? 0));
  return [...by].sort((a, b) => b[0].localeCompare(a[0]));
}

/**
 * The average a day over the days before `today` in a spentPerDay list, without the dates you left
 * out; nothing without such days. `leftOut` lists the days before today that were left out.
 */
export function averageBefore(
  perDay: [string, number][],
  today: string,
  leaveOut: ReadonlySet<string> = new Set(),
): { perDay: number; days: number; leftOut: string[] } | undefined {
  const before = perDay.filter(([date]) => date < today);
  const counted = before.filter(([date]) => !leaveOut.has(date));
  if (!counted.length) return undefined;
  return {
    perDay: counted.reduce((sum, [, value]) => sum + value, 0) / counted.length,
    days: counted.length,
    leftOut: before.filter(([date]) => leaveOut.has(date)).map(([date]) => date),
  };
}

// --- Days left out of the food average -------------------------------------------
// A travel day with one meal would pull the average down. Kept as "country:date", shared with the trip.

const AVERAGE_SKIPS = 'averageSkips';
const skipKey = (country: string, date: string) => `${country}:${date}`;

export function useAverageSkips(): ReadonlySet<string> {
  const list = useLiveQuery(async () => ((await getMeta(AVERAGE_SKIPS)) as string[] | undefined) ?? [], []);
  return new Set(list ?? []);
}

/** The dates in one country left out of its food average. */
export function skippedIn(skips: ReadonlySet<string>, country: string): Set<string> {
  return new Set([...skips].filter((k) => k.startsWith(`${country}:`)).map((k) => k.slice(country.length + 1)));
}

export async function setAverageSkip(country: string, date: string, leaveOut: boolean): Promise<void> {
  const list = new Set(((await getMeta(AVERAGE_SKIPS)) as string[] | undefined) ?? []);
  if (leaveOut) list.add(skipKey(country, date));
  else list.delete(skipKey(country, date));
  await setSharedMeta(AVERAGE_SKIPS, [...list].sort());
}

/** What a day's expenses add up to per category, in EUR, the largest first. */
export function spentByCategoryOn(expenses: Expense[], date: string, rate: (c: string) => number | undefined): [ExpenseCategory, number][] {
  const by = new Map<ExpenseCategory, number>();
  for (const e of expenses) {
    const value = e.date === date ? eurOf(e, rate) : undefined;
    if (value !== undefined) by.set(e.category, (by.get(e.category) ?? 0) + value);
  }
  return [...by].sort((a, b) => b[1] - a[1]);
}

const csvCell = (v: string | number | undefined) => {
  const s = v === undefined ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function expensesCsv(expenses: Expense[], rate: (c: string) => number | undefined, travellers?: Travellers): string {
  const head = ['date', 'country', 'category', 'for', 'amount', 'currency', 'eur', 'note'];
  const rows = [...expenses]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((e) =>
      [e.date, e.country, CATEGORY_LABELS[e.category], whoLabel(forWhomOf(e), travellers), e.amount, e.currency, eurOf(e, rate)?.toFixed(2), e.note]
        .map(csvCell)
        .join(','),
    );
  return [head.join(','), ...rows].join('\n') + '\n';
}
