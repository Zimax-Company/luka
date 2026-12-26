import { Account, AccountWithStats, CreateAccountRequest, UpdateAccountRequest, AccountType } from '@/types/account';
import { createPrismaClient } from '@/lib/prismaClient';
import { uniqueHandle } from '@/lib/handle';

const prisma = createPrismaClient();

export class PrismaAccountService {
  
  private static logDatabaseOperation(operation: string, details?: string) {
    console.log(`🏦 ACCOUNT DATABASE OPERATION: ${operation}`);
    if (details) console.log(`   Details: ${details}`);
  }

  // Calculate an account's balance in real-time, respecting its mode:
  //   PERSONAL → income − expense (from entries)
  //   BUSINESS → revenue − costs (Orders − Costs), matching the P&L. Business
  //     accounts have no entries, so summing entries always returned 0 — this is
  //     why the switcher showed 0 for business accounts.
  // Current calendar year in Lagos time (the business timezone).
  static currentYear(): number {
    return Number(new Intl.DateTimeFormat('en', { timeZone: 'Africa/Lagos', year: 'numeric' }).format(new Date()));
  }

  // Net (income − expenses) for one calendar year. This is what the mobile
  // dashboard shows by default, so the account switcher uses it too.
  private static async calculateYearBalance(accountId: string, year: number): Promise<number> {
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year + 1, 0, 1));
    const rows = await prisma.$queryRaw<Array<{ net: unknown }>>`
      SELECT COALESCE(SUM(CASE WHEN c.type = 'INCOME' THEN t.amount ELSE -t.amount END), 0) AS net
      FROM entries t
      JOIN categories c ON t.category_id = c.id
      WHERE t.account_id = ${accountId} AND t.date >= ${start} AND t.date < ${end}
    `;
    return Number(rows[0]?.net ?? 0);
  }

  private static async calculateBalance(accountId: string, mode?: string): Promise<number> {
    if (mode === 'BUSINESS') {
      const [orders, costs] = await Promise.all([
        prisma.order.aggregate({
          _sum: { amount: true },
          where: { accountId, status: { not: 'CANCELLED' } },
        }),
        prisma.cost.aggregate({ _sum: { amount: true }, where: { accountId } }),
      ]);
      return Number(orders._sum.amount ?? 0) - Number(costs._sum.amount ?? 0);
    }

    const balanceResult = await prisma.$queryRaw<Array<{
      total_income: number;
      total_expenses: number;
    }>>`
      SELECT
        COALESCE(SUM(CASE WHEN c.type = 'INCOME' THEN t.amount ELSE 0 END), 0) as total_income,
        COALESCE(SUM(CASE WHEN c.type = 'EXPENSE' THEN t.amount ELSE 0 END), 0) as total_expenses
      FROM entries t
      JOIN categories c ON t.category_id = c.id
      WHERE t.account_id = ${accountId}
    `;

    const balance = balanceResult[0] || { total_income: 0, total_expenses: 0 };
    return Number(balance.total_income) - Number(balance.total_expenses);
  }

  // Get all accounts from the database
  static async getAll(): Promise<Account[]> {
    this.logDatabaseOperation('SELECT * FROM accounts WHERE is_active = TRUE ORDER BY created_at DESC');
    
    const result = await prisma.account.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' }
    });
    
    console.log(`✅ Database returned ${result.length} active accounts`);
    
    // Calculate balance for each account in real-time
    const accountsWithBalances = await Promise.all(result.map(async (account: any) => {
      const currentBalance = await this.calculateBalance(account.id, account.mode);
      const yearBalance =
        account.mode === 'BUSINESS' ? null : await this.calculateYearBalance(account.id, this.currentYear());
      
      return {
        id: account.id,
        name: account.name,
        description: account.description || undefined,
        handle: account.handle,
        mode: account.mode,
        userId: account.userId,
        type: account.type as AccountType,
        currency: account.currency,
        currentBalance: currentBalance,
        yearBalance,
        balanceYear: this.currentYear(),
        isActive: account.isActive,
        createdAt: account.createdAt.toISOString(),
        updatedAt: account.updatedAt.toISOString()
      };
    }));
    
    return accountsWithBalances;
  }

  // Get account by ID from the database
  static async getById(id: string): Promise<Account | null> {
    this.logDatabaseOperation('SELECT * FROM accounts WHERE id = ? AND is_active = TRUE', `id=${id}`);
    
    const account = await prisma.account.findFirst({
      where: { 
        id,
        isActive: true
      }
    });
    
    if (account) {
      console.log(`✅ Database found account: ${account.name} (${account.type})`);
      
      // Calculate current balance in real-time
      const currentBalance = await this.calculateBalance(id, account.mode);
      const yearBalance =
        account.mode === 'BUSINESS' ? null : await this.calculateYearBalance(id, this.currentYear());
      
      return {
        id: account.id,
        name: account.name,
        description: account.description || undefined,
        handle: account.handle,
        mode: account.mode,
        userId: account.userId,
        type: account.type as AccountType,
        currency: account.currency,
        currentBalance: currentBalance,
        yearBalance,
        balanceYear: this.currentYear(),
        isActive: account.isActive,
        createdAt: account.createdAt.toISOString(),
        updatedAt: account.updatedAt.toISOString()
      };
    } else {
      console.log(`❌ Database: No active account found with id=${id}`);
      return null;
    }
  }

  // Get account with statistics
  static async getWithStats(id: string): Promise<AccountWithStats | null> {
    const account = await this.getById(id);
    if (!account) return null;

    this.logDatabaseOperation('Calculating account statistics', `accountId=${id}`);

    // Get transaction statistics
    const stats = await prisma.$queryRaw<Array<{
      total_income: number;
      total_expenses: number;
      transaction_count: number;
    }>>`
      SELECT 
        COALESCE(SUM(CASE WHEN c.type = 'INCOME' THEN t.amount ELSE 0 END), 0) as total_income,
        COALESCE(SUM(CASE WHEN c.type = 'EXPENSE' THEN t.amount ELSE 0 END), 0) as total_expenses,
        COUNT(t.id) as transaction_count
      FROM entries t
      JOIN categories c ON t.category_id = c.id
      WHERE t.account_id = ${id}
    `;

    // Get category count
    const categoryResult = await prisma.category.count({
      where: { accountId: id }
    });

    const accountStats = stats[0] || { total_income: 0, total_expenses: 0, transaction_count: 0 };

    return {
      ...account,
      totalIncome: Number(accountStats.total_income),
      totalExpenses: Number(accountStats.total_expenses),
      netAmount: Number(accountStats.total_income) - Number(accountStats.total_expenses),
      transactionCount: Number(accountStats.transaction_count),
      categoryCount: categoryResult
    };
  }

  // Create new account in the database
  static async create(data: CreateAccountRequest): Promise<Account> {
    this.logDatabaseOperation('INSERT INTO accounts (name, type, currency) VALUES (?, ?, ?)', 
      `${data.name} (${data.type}) - ${data.currency}`);
    
    // Denormalise the owner's customer onto the account so access scoping and
    // notifications can resolve the tenant without an extra join.
    const owner = await prisma.user.findUnique({
      where: { id: data.userId },
      select: { customerId: true },
    });
    const handle = await uniqueHandle(data.handle || data.name);

    const newAccount = await prisma.account.create({
      data: {
        userId: data.userId,
        customerId: owner?.customerId ?? null,
        handle,
        mode: data.mode ?? 'PERSONAL',
        name: data.name,
        description: data.description,
        type: data.type,
        currency: data.currency || 'NGN',
        isActive: true
      }
    });

    console.log(`✅ Database created account with id=${newAccount.id}`);

    return {
      id: newAccount.id,
      name: newAccount.name,
      description: newAccount.description || undefined,
      handle: newAccount.handle,
        mode: newAccount.mode,
      userId: newAccount.userId,
      type: newAccount.type as AccountType,
      currency: newAccount.currency,
      currentBalance: 0, // New account starts with 0 balance
      isActive: newAccount.isActive,
      createdAt: newAccount.createdAt.toISOString(),
      updatedAt: newAccount.updatedAt.toISOString()
    };
  }

  // Update account in the database
  static async update(id: string, data: UpdateAccountRequest): Promise<Account | null> {
    const updateFields = Object.keys(data).join(', ');
    this.logDatabaseOperation('UPDATE accounts SET updated_at = NOW() WHERE id = ?', `id=${id}, fields=[${updateFields}]`);
    
    try {
      // Re-slug + de-dupe an explicitly changed handle.
      const updateData: UpdateAccountRequest & { handle?: string } = { ...data };
      if (data.handle !== undefined) {
        updateData.handle = await uniqueHandle(data.handle, id);
      }

      const updatedAccount = await prisma.account.update({
        where: { id },
        data: updateData
      });

      console.log(`✅ Database updated account: ${updatedAccount.name} (${updatedAccount.type})`);

      // Calculate current balance in real-time
      const currentBalance = await this.calculateBalance(id, updatedAccount.mode);
      const yearBalance =
        updatedAccount.mode === 'BUSINESS' ? null : await this.calculateYearBalance(id, this.currentYear());

      return {
        id: updatedAccount.id,
        name: updatedAccount.name,
        description: updatedAccount.description || undefined,
        handle: updatedAccount.handle,
        mode: updatedAccount.mode,
        userId: updatedAccount.userId,
        type: updatedAccount.type as AccountType,
        currency: updatedAccount.currency,
        currentBalance: currentBalance,
        yearBalance,
        balanceYear: this.currentYear(),
        isActive: updatedAccount.isActive,
        createdAt: updatedAccount.createdAt.toISOString(),
        updatedAt: updatedAccount.updatedAt.toISOString()
      };
    } catch (error) {
      console.log(`❌ Database: No account found with id=${id} to update`);
      return null;
    }
  }

  // Soft delete account (set isActive to false)
  static async delete(id: string): Promise<void> {
    this.logDatabaseOperation('UPDATE accounts SET is_active = FALSE WHERE id = ?', `id=${id}`);
    
    try {
      const updatedAccount = await prisma.account.update({
        where: { id },
        data: { isActive: false }
      });
      console.log(`✅ Database deactivated account: ${updatedAccount.name}`);
    } catch (error) {
      console.log(`⚠️  Database: No account found with id=${id} to deactivate`);
    }
  }

  // Get accounts by type
  static async getByType(type: AccountType): Promise<Account[]> {
    this.logDatabaseOperation('SELECT * FROM accounts WHERE type = ? AND is_active = TRUE ORDER BY name ASC', `type=${type}`);
    
    const result = await prisma.account.findMany({
      where: { 
        type,
        isActive: true
      },
      orderBy: { name: 'asc' }
    });
    
    console.log(`✅ Database returned ${result.length} ${type} accounts`);
    
    // Calculate balance for each account in real-time
    const accountsWithBalances = await Promise.all(result.map(async (account: any) => {
      const currentBalance = await this.calculateBalance(account.id, account.mode);
      const yearBalance =
        account.mode === 'BUSINESS' ? null : await this.calculateYearBalance(account.id, this.currentYear());
      
      return {
        id: account.id,
        name: account.name,
        description: account.description || undefined,
        handle: account.handle,
        mode: account.mode,
        userId: account.userId,
        type: account.type as AccountType,
        currency: account.currency,
        currentBalance: currentBalance,
        yearBalance,
        balanceYear: this.currentYear(),
        isActive: account.isActive,
        createdAt: account.createdAt.toISOString(),
        updatedAt: account.updatedAt.toISOString()
      };
    }));
    
    return accountsWithBalances;
  }
}
