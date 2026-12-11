import { API_BASE_URL, getAuthHeaders } from './client';

interface CreateExpenseData {
  shopId: string;
  category: string;
  description: string;
  amount: number;
  expenseDate?: string;
}

// Prisma Decimal fields serialize as JSON strings; screens call .toFixed()
// on amounts, so normalize money fields to numbers at the API boundary.
const toNumber = (value: unknown): number | undefined => {
  if (value === null || value === undefined) return undefined;
  const n = Number(value);
  return Number.isNaN(n) ? undefined : n;
};

const normalizeExpense = (expense: any): any =>
  expense && typeof expense === 'object' ? { ...expense, amount: toNumber(expense.amount) } : expense;

const normalizeExpensesResponse = (body: any) => {
  if (Array.isArray(body?.expenses)) {
    return { ...body, expenses: body.expenses.map(normalizeExpense) };
  }
  if (body?.expense) {
    return { ...body, expense: normalizeExpense(body.expense) };
  }
  return body;
};

export const expensesApi = {
  async getExpenses(shopId: string): Promise<{ expenses: any[] }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/expenses?shopId=${shopId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch expenses');
    }

    return normalizeExpensesResponse(await response.json());
  },

  async createExpense(data: CreateExpenseData): Promise<{ expense: any }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/expenses`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to create expense');
    }

    return normalizeExpensesResponse(await response.json());
  },
};
