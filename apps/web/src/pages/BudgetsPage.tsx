import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest, BudgetsResponse } from '../lib/api';
import { formatPeriodLabel, formatRupiah, getTodayWib } from '../lib/format';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { RupiahInput } from '../components/RupiahInput';
import { SelectField } from '../components/SelectField';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import {
  ArrowNarrowLeftIcon,
  ArrowNarrowRightIcon,
  ChartPieIcon,
  CopyIcon,
  PenIcon,
  PlusIcon,
  TrashIcon,
} from '../components/icons';

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function statusMeta(status: 'safe' | 'warning' | 'exceeded') {
  if (status === 'exceeded') {
    return { label: 'Terlampaui', color: 'var(--expense)', bg: 'var(--expense-soft)' };
  }
  if (status === 'warning') {
    return { label: 'Perhatian', color: 'var(--warning)', bg: 'var(--warning-soft)' };
  }
  return { label: 'Aman', color: 'var(--income)', bg: 'var(--income-soft)' };
}

export function BudgetsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [month, setMonth] = useState(() => getTodayWib().slice(0, 7));
  const [sheetOpen, setSheetOpen] = useState(false);
  const [targetCategoryId, setTargetCategoryId] = useState<string>('__TOTAL__');
  const [amountInput, setAmountInput] = useState('');
  const [editingBudgetId, setEditingBudgetId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const budgetsQuery = useQuery({
    queryKey: ['budgets', month],
    queryFn: () => apiRequest<BudgetsResponse>(`/budgets?month=${month}`),
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['budgets'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
    ]);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsed = Math.trunc(Number(amountInput.replace(/[^\d]/g, '') || '0'));
      if (parsed <= 0) throw new Error('Masukkan batas anggaran lebih dari Rp 0.');
      return apiRequest('/budgets', {
        method: 'PUT',
        body: JSON.stringify({
          month,
          categoryId: targetCategoryId === '__TOTAL__' ? null : targetCategoryId,
          amount: parsed,
        }),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setSheetOpen(false);
      showToast({ message: 'Anggaran berhasil disimpan.' });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyimpan anggaran.'
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/budgets/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await invalidate();
      setSheetOpen(false);
      showToast({ message: 'Batas anggaran dihapus.' });
    },
  });

  const copyPrevMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ copiedCount: number }>('/budgets/copy-previous', {
        method: 'POST',
        body: JSON.stringify({ month }),
      }),
    onSuccess: async (res) => {
      await invalidate();
      showToast({ message: `${res.copiedCount} batas anggaran disalin dari bulan sebelumnya.` });
    },
    onError: (err) => {
      showToast({
        message:
          err instanceof ApiError ? err.message : 'Gagal menyalin anggaran bulan sebelumnya.',
        tone: 'error',
      });
    },
  });

  const data = budgetsQuery.data;

  const openAddSheet = (defaultCatId?: string) => {
    setEditingBudgetId(null);
    setTargetCategoryId(defaultCatId ?? (data?.unbudgetedCategories[0]?.id || '__TOTAL__'));
    setAmountInput('');
    setFormError(null);
    setSheetOpen(true);
  };

  const openEditSheet = (id: string, categoryId: string | null, amount: number) => {
    setEditingBudgetId(id);
    setTargetCategoryId(categoryId ?? '__TOTAL__');
    setAmountInput(String(amount));
    setFormError(null);
    setSheetOpen(true);
  };

  const periodLabel = data
    ? formatPeriodLabel(month, data.period.startDate, data.period.endDate, data.period.periodStartDay)
    : month;

  return (
    <div className="pb-6">
      <PageHeader
        title="Anggaran"
        subtitle="Tetapkan batas pengeluaran bulanan per kategori atau total bulanan."
        backTo="/lainnya"
        action={
          <button
            type="button"
            onClick={() => openAddSheet()}
            className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
          >
            <PlusIcon size={16} />
            <span>Atur Batas</span>
          </button>
        }
      />

      {/* Month Navigator */}
      <div className="surface-card mb-5 flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          aria-label="Bulan sebelumnya"
          onClick={() => setMonth((m) => shiftMonth(m, -1))}
          className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
        >
          <ArrowNarrowLeftIcon size={18} />
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold">{periodLabel}</p>
          {data && (
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Ambang perhatian: {data.warningThreshold}%
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="Bulan berikutnya"
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
          className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
        >
          <ArrowNarrowRightIcon size={18} />
        </button>
      </div>

      {budgetsQuery.isLoading ? (
        <LoadingState label="Memuat anggaran bulan ini..." />
      ) : budgetsQuery.isError ? (
        <ErrorState
          message={
            budgetsQuery.error instanceof Error
              ? budgetsQuery.error.message
              : 'Data anggaran tidak dapat dimuat.'
          }
          onRetry={() => void budgetsQuery.refetch()}
        />
      ) : data ? (
        <div className="space-y-5">
          {/* Overall Monthly Budget Card */}
          <section aria-label="Batas total bulanan" className="obsidian-hero p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-white/70">Total Pengeluaran Periode</p>
                <p className="tabular-nums mt-1 text-3xl font-bold text-white">
                  {formatRupiah(data.totalMonthExpense)}
                </p>
                {data.totalBudget ? (
                  <p className="tabular-nums mt-1 text-xs text-white/75">
                    dari batas total {formatRupiah(data.totalBudget.amount)} (sisa{' '}
                    {formatRupiah(data.totalBudget.remaining)})
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-white/65">
                    Batas total bulanan belum diatur (opsional).
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {data.totalBudget ? (
                  <button
                    type="button"
                    onClick={() =>
                      openEditSheet(data.totalBudget!.id, null, data.totalBudget!.amount)
                    }
                    className="obsidian-pill inline-flex items-center gap-1.5 px-3.5 text-xs font-medium"
                  >
                    <PenIcon size={14} />
                    <span>Ubah Total</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openAddSheet('__TOTAL__')}
                    className="obsidian-pill inline-flex items-center gap-1.5 px-3.5 text-xs font-medium"
                  >
                    <PlusIcon size={14} />
                    <span>Batas Total</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={copyPrevMutation.isPending}
                  onClick={() => copyPrevMutation.mutate()}
                  className="obsidian-pill inline-flex items-center gap-1.5 px-3.5 text-xs font-medium"
                >
                  <CopyIcon size={14} />
                  <span>Salin Bulan Lalu</span>
                </button>
              </div>
            </div>

            {data.totalBudget && (
              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {statusMeta(data.totalBudget.status).label}
                  </span>
                  <span className="tabular-nums text-white/80">{data.totalBudget.percentage}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, data.totalBudget.percentage)}%`,
                      backgroundColor:
                        data.totalBudget.status === 'exceeded'
                          ? '#FF6961'
                          : data.totalBudget.status === 'warning'
                            ? '#FFB340'
                            : '#34D369',
                    }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Per-category Budgets */}
          <section aria-label="Anggaran per kategori">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="headline-text">Anggaran per Kategori</h2>
              <span className="tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
                Total alokasi: {formatRupiah(data.sumCategoryBudgets)}
              </span>
            </div>

            {data.items.length === 0 ? (
              <EmptyState
                icon={<ChartPieIcon size={24} />}
                title="Belum ada anggaran kategori bulan ini"
                description="Tetapkan batas pengeluaran per kategori atau salin anggaran dari bulan sebelumnya."
                actionLabel="Tambah Batas Kategori"
                onAction={() => openAddSheet()}
              />
            ) : (
              <div className="space-y-3">
                {data.items.map((item) => {
                  const meta = statusMeta(item.status);
                  return (
                    <div key={item.id} className="surface-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-[15px] font-semibold">
                              {item.categoryName}
                            </h3>
                            <span
                              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                              style={{ backgroundColor: meta.bg, color: meta.color }}
                            >
                              {meta.label}
                            </span>
                          </div>
                          <p
                            className="tabular-nums mt-1 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Terpakai {formatRupiah(item.spent)} dari {formatRupiah(item.amount)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="text-right">
                            <p
                              className="tabular-nums text-sm font-bold"
                              style={{
                                color:
                                  item.remaining < 0 ? 'var(--expense)' : 'var(--text-primary)',
                              }}
                            >
                              {item.remaining < 0 ? 'Lebih ' : 'Sisa '}
                              {formatRupiah(Math.abs(item.remaining))}
                            </p>
                            <p className="tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {item.percentage}%
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Ubah anggaran ${item.categoryName}`}
                            onClick={() => openEditSheet(item.id, item.categoryId, item.amount)}
                            className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
                          >
                            <PenIcon size={16} />
                          </button>
                        </div>
                      </div>

                      <div
                        className="mt-3 h-2 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--bg-secondary)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, item.percentage)}%`,
                            backgroundColor: meta.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Unbudgeted Categories with spending */}
          {data.unbudgetedCategories.some((c) => c.spent > 0) && (
            <section aria-label="Pengeluaran tanpa anggaran">
              <h2 className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Kategori dengan Pengeluaran Belum Beranggaran
              </h2>
              <div className="surface-card overflow-hidden">
                <ul>
                  {data.unbudgetedCategories
                    .filter((c) => c.spent > 0)
                    .map((cat, idx, arr) => (
                      <li
                        key={cat.id}
                        className={`flex min-h-[54px] items-center justify-between gap-3 px-4 py-2.5 ${
                          idx < arr.length - 1 ? 'hairline-b' : ''
                        }`}
                      >
                        <div>
                          <p className="text-sm font-medium">{cat.name}</p>
                          <p className="tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
                            Terpakai {formatRupiah(cat.spent)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openAddSheet(cat.id)}
                          className="btn-secondary px-3 text-xs"
                        >
                          Atur Batas
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            </section>
          )}
        </div>
      ) : null}

      {/* Add / Edit Budget Sheet */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editingBudgetId ? 'Ubah Batas Anggaran' : 'Atur Batas Anggaran'}
        footer={
          <div className="flex items-center gap-3">
            {editingBudgetId && (
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(editingBudgetId)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-2xl px-4 text-sm font-semibold"
                style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
              >
                <TrashIcon size={16} />
                <span>Hapus</span>
              </button>
            )}
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="btn-primary flex-1 text-base"
            >
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Anggaran'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="bud-cat" className="mb-1.5 block text-sm font-medium">
              Target Anggaran
            </label>
            <SelectField
              id="bud-cat"
              label="Target Anggaran"
              value={targetCategoryId}
              disabled={Boolean(editingBudgetId)}
              onChange={setTargetCategoryId}
              options={[
                { value: '__TOTAL__', label: 'Batas Total Bulanan', meta: 'Semua' },
                ...(data?.items ?? []).map((i) => ({
                  value: i.categoryId,
                  label: i.categoryName,
                  meta: 'Sudah diatur',
                })),
                ...(data?.unbudgetedCategories ?? []).map((c) => ({
                  value: c.id,
                  label: c.name,
                })),
              ]}
            />
          </div>

          <div>
            <label htmlFor="bud-amount" className="mb-1.5 block text-sm font-medium">
              Batas Nominal per Bulan (Rupiah)
            </label>
            <RupiahInput
              id="bud-amount"
              value={amountInput}
              onChange={setAmountInput}
              placeholder="Contoh: 1.500.000"
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {formError}
            </p>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
