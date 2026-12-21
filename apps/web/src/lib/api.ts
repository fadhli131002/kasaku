export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...options,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.'
    );
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  }

  if (!response.ok) {
    const errBody = data as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      errBody?.error?.code || 'REQUEST_FAILED',
      errBody?.error?.message || 'Permintaan gagal diproses. Silakan coba kembali.'
    );
  }

  return data as T;
}

// Shared DTO types
export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  mustChangePassword: boolean;
  periodStartDay: number;
  budgetWarningThreshold: number;
  shareOverviewWithMembers?: boolean;
}

export interface AdminUserItem {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

export type WalletType = 'cash' | 'bank' | 'ewallet' | 'other';

export interface WalletItem {
  id: string;
  name: string;
  institution?: string | null;
  type: WalletType;
  openingBalance: number;
  balance: number;
  isLiquid: boolean;
  isFamilyShared?: boolean;
  isOwner?: boolean;
  ownerName?: string;
  isArchived: boolean;
  createdAt: string;
}

export interface CategoryItem {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  isArchived: boolean;
  sortOrder: number;
  usageCount: number;
}

export interface TransactionItem {
  id: string;
  walletId: string;
  categoryId: string;
  kind: 'income' | 'expense' | 'transfer';
  amount: number;
  occurredOn: string;
  note: string;
  isAdjustment: boolean;
  visibleToFamily?: boolean;
  transferPairId?: string | null;
  clientId?: string | null;
  receiptId?: string | null;
  receiptMimeType?: string | null;
  createdAt?: string;
  updatedAt?: string;
  wallet: { id: string; name: string; type: string; isFamilyShared?: boolean };
  category: { id: string; name: string; kind: string; isSystem: boolean };
  recordedBy?: { id: string; displayName: string; role?: 'admin' | 'member'; isSelf: boolean };
}

export interface TemplateItem {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  amount: number;
  walletId: string;
  categoryId: string;
  note: string;
  wallet: { id: string; name: string; isArchived: boolean };
  category: { id: string; name: string; kind: string; isArchived: boolean };
}

export interface DashboardSummary {
  period: {
    monthKey: string;
    startDate: string;
    endDate: string;
    periodStartDay: number;
  };
  totalActiveBalance: number;
  totalLiquidBalance: number;
  activeWalletCount: number;
  canMonitorFamily?: boolean;
  wallets: {
    id: string;
    name: string;
    institution?: string | null;
    type: WalletType;
    isLiquid: boolean;
    isFamilyShared?: boolean;
    isOwner?: boolean;
    ownerName?: string;
    balance: number;
  }[];
  goalsTotalSaved: number;
  primaryGoal: {
    id: string;
    name: string;
    type: 'general' | 'emergency' | 'house';
    status: string;
    savedAmount: number;
    targetAmount: number;
    progressPercentage: number;
  } | null;
  debtsSummary: {
    totalActivePayable: number;
    totalActiveReceivable: number;
    activeCount: number;
  };
  financialHealth: {
    insufficientData: boolean;
    score: number | null;
    label: string;
  };
  periodIncome: number;
  periodExpense: number;
  periodNet: number;
  budgetSummary: {
    hasBudget: boolean;
    overallLimit: number | null;
    spent: number;
    percentage: number | null;
    status: 'safe' | 'warning' | 'exceeded' | null;
    exceededCount: number;
    warningCount: number;
    categoryCount: number;
  };
  defaultWalletId: string | null;
  recentTransactions: TransactionItem[];
}

export interface BudgetItemDTO {
  id: string;
  categoryId: string;
  categoryName: string;
  amount: number;
  spent: number;
  remaining: number;
  percentage: number;
  status: 'safe' | 'warning' | 'exceeded';
}

export interface BudgetsResponse {
  month: string;
  period: {
    startDate: string;
    endDate: string;
    periodStartDay: number;
  };
  warningThreshold: number;
  totalMonthExpense: number;
  sumCategoryBudgets: number;
  totalBudget: {
    id: string;
    amount: number;
    spent: number;
    remaining: number;
    percentage: number;
    status: 'safe' | 'warning' | 'exceeded';
  } | null;
  items: BudgetItemDTO[];
  unbudgetedCategories: {
    id: string;
    name: string;
    spent: number;
  }[];
}

export interface MonthlyReportResponse {
  month: string;
  period: {
    startDate: string;
    endDate: string;
    periodStartDay: number;
  };
  summary: {
    totalIncome: number;
    totalExpense: number;
    netCashflow: number;
    savingsRatio: number | null;
  };
  comparison: {
    previousMonth: string;
    previousIncome: number;
    previousExpense: number;
    incomeDiff: number;
    incomeDiffPct: number | null;
    expenseDiff: number;
    expenseDiffPct: number | null;
  };
  expenseByCategory: {
    categoryId: string;
    categoryName: string;
    amount: number;
    count: number;
    percentage: number;
  }[];
  topTransactions: {
    id: string;
    kind: 'income' | 'expense';
    amount: number;
    occurredOn: string;
    note: string;
    categoryName: string;
    walletName: string;
  }[];
  budgetRealization: {
    overallLimit: number | null;
    items: {
      categoryId: string;
      categoryName: string;
      budgetAmount: number;
      spentAmount: number;
      percentage: number;
      status: 'safe' | 'warning' | 'exceeded';
    }[];
  };
  sixMonthTrend: {
    monthKey: string;
    label: string;
    income: number;
    expense: number;
    net: number;
  }[];
  dailyBalanceTrend: {
    date: string;
    dayLabel: string;
    balance: number;
  }[];
  goalsSummary: {
    totalContributedThisMonth: number;
    contributionCount: number;
  };
  debtsSummary: {
    debtPaidThisMonth: number;
    receivableCollectedThisMonth: number;
    paymentCount: number;
  };
}

export interface ReceiptExtraction {
  document_type: 'expense_receipt' | 'income_proof' | 'unknown';
  merchant: string;
  date: string;
  total: number;
  items: { name: string; quantity: number; price: number }[];
  payment_method: string;
  suggested_category: string;
  confidence: number;
  field_confidence: {
    document_type: number;
    merchant: number;
    date: number;
    total: number;
    suggested_category: number;
  };
}

export interface ReceiptDuplicateWarning {
  id: string;
  occurredOn: string;
  amount: number;
  note: string;
  categoryName: string;
  walletName: string;
}

export interface ReceiptRecord {
  id: string;
  status: 'pending' | 'processed' | 'failed';
  hasImage: boolean;
  extracted: ReceiptExtraction | null;
  confidence: number | null;
  linkedTransactionId?: string | null;
  cached?: boolean;
  duplicateWarning?: ReceiptDuplicateWarning | null;
  createdAt: string;
}

export interface ReceiptListResponse {
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  receipts: ReceiptRecord[];
}

export interface ReceiptUploadResponse {
  receipt: ReceiptRecord;
}

export interface GoalItemDTO {
  id: string;
  type: 'general' | 'emergency' | 'house';
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate: string | null;
  status: 'active' | 'paused' | 'completed' | 'archived';
  sourceWalletId: string | null;
  sourceWallet: { id: string; name: string } | null;
  mortgageParams: {
    housePrice: number;
    downPaymentPercent: number;
    tenorYears: number;
    annualInterestRate: number;
  } | null;
  remainingAmount: number;
  progressPercentage: number;
  remainingMonths: number | null;
  requiredMonthlySaving: number | null;
  averageMonthlyContribution: number;
  projectedCompletionDate: string | null;
  contributions: {
    id: string;
    amount: number;
    contributedOn: string;
    createdAt: string;
  }[];
}

export interface GoalsListResponse {
  goals: GoalItemDTO[];
  totalSavedAllActive: number;
}

export interface MortgageSimulationDTO {
  housePrice: number;
  downPaymentPercent: number;
  downPaymentAmount: number;
  loanPrincipal: number;
  tenorYears: number;
  tenorMonths: number;
  annualInterestRate: number;
  monthlyInstallment: number;
  totalPayment: number;
  totalInterest: number;
  averageMonthlyIncome: number;
  installmentToIncomeRatio: number | null;
}

export interface DebtItemDTO {
  id: string;
  direction: 'payable' | 'receivable';
  counterparty: string;
  principal: number;
  paidAmount: number;
  remainingAmount: number;
  startDate: string;
  dueDate: string | null;
  monthlyInstallment: number | null;
  interestRate: number | null;
  status: 'active' | 'paid';
  note: string;
  isOverdue: boolean;
  isDueSoon: boolean;
  payments: {
    id: string;
    amount: number;
    paidOn: string;
  }[];
}

export interface DebtsListResponse {
  summary: {
    totalActivePayable: number;
    totalActiveReceivable: number;
    overdueCount: number;
    dueSoonCount: number;
  };
  debts: DebtItemDTO[];
}

export interface FinancialHealthResponse {
  insufficientData: boolean;
  daysOfData: number;
  daysRequired: number;
  earliestTransactionDate: string | null;
  score: number | null;
  label: string;
  indicators: {
    key: 'savings_ratio' | 'emergency_fund' | 'debt_service' | 'budget_compliance';
    title: string;
    value: number | null;
    formattedValue: string;
    thresholdText: string;
    status: 'poor' | 'adequate' | 'healthy';
    score: number;
    weight: number;
    explanation: string;
  }[];
  recommendations: string[];
  sixMonthTrend: {
    monthKey: string;
    label: string;
    score: number | null;
  }[];
}

export interface RecurringRuleDTO {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  amount: number;
  walletId: string;
  walletName: string;
  categoryId: string;
  categoryName: string;
  note: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  nextRunOn: string;
  endOn: string | null;
  isActive: boolean;
}

export interface NotificationItemDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  unreadCount: number;
  webPushSupported: boolean;
  webPushSubscribed: boolean;
  notifications: NotificationItemDTO[];
}

