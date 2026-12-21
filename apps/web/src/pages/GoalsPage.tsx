import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  apiRequest,
  GoalItemDTO,
  GoalsListResponse,
  MortgageSimulationDTO,
  WalletItem,
} from '../lib/api';
import { formatRupiah, formatShortDate, getTodayWib } from '../lib/format';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { DatePicker } from '../components/DatePicker';
import { RupiahInput } from '../components/RupiahInput';
import { SelectField } from '../components/SelectField';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import {
  CheckedIcon,
  HomeIcon,
  PlusIcon,
  ShieldCheckIcon,
  TargetIcon,
  TrashIcon,
  TriangleAlertIcon,
} from '../components/icons';

const GOAL_TYPE_LABELS: Record<'general' | 'emergency' | 'house', string> = {
  general: 'Tabungan Umum',
  emergency: 'Dana Darurat',
  house: 'Pembelian Rumah',
};

const GOAL_STATUS_LABELS: Record<'active' | 'paused' | 'completed' | 'archived', string> = {
  active: 'Aktif',
  paused: 'Dijeda',
  completed: 'Tercapai',
  archived: 'Arsip',
};

export function GoalsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [showArchived, setShowArchived] = useState(false);

  // Create/Edit Goal sheet
  const [formOpen, setFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalItemDTO | null>(null);
  const [type, setType] = useState<'general' | 'emergency' | 'house'>('general');
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [sourceWalletId, setSourceWalletId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Contribution sheet
  const [contribGoal, setContribGoal] = useState<GoalItemDTO | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribDate, setContribDate] = useState(getTodayWib());
  const [linkWallet, setLinkWallet] = useState(true);
  const [contribWalletId, setContribWalletId] = useState('');
  const [contribError, setContribError] = useState<string | null>(null);

  // Detail/History sheet
  const [detailGoal, setDetailGoal] = useState<GoalItemDTO | null>(null);

  // KPR Mortgage Simulator sheet (FR-GOL-05)
  const [kprOpen, setKprOpen] = useState(false);
  const [housePrice, setHousePrice] = useState('600000000');
  const [dpPercent, setDpPercent] = useState('20');
  const [tenorYears, setTenorYears] = useState('15');
  const [interestRate, setInterestRate] = useState('8.5');
  const [kprResult, setKprResult] = useState<MortgageSimulationDTO | null>(null);
  const [kprError, setKprError] = useState<string | null>(null);

  const goalsQuery = useQuery({
    queryKey: ['goals', showArchived],
    queryFn: () => apiRequest<GoalsListResponse>(`/goals?includeArchived=${showArchived}`),
  });

  const walletsQuery = useQuery({
    queryKey: ['wallets', false],
    queryFn: () => apiRequest<{ wallets: WalletItem[] }>('/wallets?includeArchived=false'),
  });

  const activeWallets = walletsQuery.data?.wallets ?? [];

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['goals'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['wallets'] }),
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['financial-health'] }),
      queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
    ]);
  };

  const openCreate = (preset?: {
    type?: 'general' | 'emergency' | 'house';
    name?: string;
    targetAmount?: number;
  }) => {
    setEditingGoal(null);
    setType(preset?.type ?? 'general');
    setName(preset?.name ?? '');
    setTargetAmount(preset?.targetAmount ? String(preset.targetAmount) : '');
    setTargetDate('');
    setSourceWalletId(activeWallets[0]?.id ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (g: GoalItemDTO) => {
    setEditingGoal(g);
    setType(g.type);
    setName(g.name);
    setTargetAmount(String(g.targetAmount));
    setTargetDate(g.targetDate ?? '');
    setSourceWalletId(g.sourceWalletId ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const openContribute = (g: GoalItemDTO) => {
    setContribGoal(g);
    setContribAmount(g.requiredMonthlySaving ? String(g.requiredMonthlySaving) : '');
    setContribDate(getTodayWib());
    setLinkWallet(true);
    setContribWalletId(g.sourceWalletId ?? activeWallets[0]?.id ?? '');
    setContribError(null);
  };

  const openKpr = (params?: GoalItemDTO['mortgageParams']) => {
    if (params) {
      setHousePrice(String(params.housePrice));
      setDpPercent(String(params.downPaymentPercent));
      setTenorYears(String(params.tenorYears));
      setInterestRate(String(params.annualInterestRate));
    }
    setKprError(null);
    setKprResult(null);
    setKprOpen(true);
  };

  const saveGoalMutation = useMutation({
    mutationFn: async () => {
      const amt = Math.trunc(Number(targetAmount.replace(/[^\d]/g, '') || '0'));
      if (!name.trim()) throw new Error('Nama target wajib diisi.');
      if (amt <= 0) throw new Error('Nominal target harus lebih dari Rp 0.');

      const payload = {
        type,
        name: name.trim(),
        targetAmount: amt,
        targetDate: targetDate || null,
        sourceWalletId: sourceWalletId || null,
      };

      if (editingGoal) {
        return apiRequest(`/goals/${editingGoal.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest('/goals', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setFormOpen(false);
      showToast({ message: editingGoal ? 'Target diperbarui.' : 'Target keuangan dibuat.' });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyimpan target.'
      );
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: GoalItemDTO['status'] }) =>
      apiRequest(`/goals/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: async () => {
      await invalidate();
      setDetailGoal(null);
      showToast({ message: 'Status target keuangan diperbarui.' });
    },
  });

  const contribMutation = useMutation({
    mutationFn: async () => {
      if (!contribGoal) return;
      const amt = Math.trunc(Number(contribAmount.replace(/[^\d]/g, '') || '0'));
      if (amt <= 0) throw new Error('Nominal setoran harus lebih dari Rp 0.');
      return apiRequest(`/goals/${contribGoal.id}/contributions`, {
        method: 'POST',
        body: JSON.stringify({
          amount: amt,
          contributedOn: contribDate,
          linkWalletTransaction: linkWallet,
          walletId: linkWallet ? contribWalletId : undefined,
        }),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setContribGoal(null);
      showToast({ message: 'Setoran target tercatat.' });
    },
    onError: (err) => {
      setContribError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal mencatat setoran.'
      );
    },
  });

  const deleteContribMutation = useMutation({
    mutationFn: ({ goalId, contribId }: { goalId: string; contribId: string }) =>
      apiRequest(`/goals/${goalId}/contributions/${contribId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await invalidate();
      setDetailGoal(null);
      showToast({ message: 'Setoran dihapus.' });
    },
  });

  const kprMutation = useMutation({
    mutationFn: async () => {
      const hp = Math.trunc(Number(housePrice.replace(/[^\d]/g, '') || '0'));
      const dp = Number(dpPercent);
      const tn = Math.trunc(Number(tenorYears));
      const rt = Number(interestRate);
      if (hp <= 0) throw new Error('Masukkan harga rumah lebih dari Rp 0.');
      if (Number.isNaN(dp) || dp < 0 || dp > 90) throw new Error('Uang muka harus 0 s.d. 90%.');
      if (Number.isNaN(tn) || tn < 1 || tn > 35) throw new Error('Tenor harus 1 s.d. 35 tahun.');
      if (Number.isNaN(rt) || rt < 0 || rt > 30) throw new Error('Suku bunga harus 0 s.d. 30%.');

      return apiRequest<{ simulation: MortgageSimulationDTO }>('/goals/mortgage-simulation', {
        method: 'POST',
        body: JSON.stringify({
          housePrice: hp,
          downPaymentPercent: dp,
          tenorYears: tn,
          annualInterestRate: rt,
        }),
      });
    },
    onSuccess: (res) => {
      setKprError(null);
      setKprResult(res.simulation);
    },
    onError: (err) => {
      setKprError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Simulasi KPR gagal.'
      );
    },
  });

  const data = goalsQuery.data;

  return (
    <div className="pb-6">
      <PageHeader
        title="Target Keuangan"
        subtitle="Pantau progres tabungan, dana darurat, dan rencana pembelian rumah."
        backTo="/lainnya"
        action={
          <button
            type="button"
            onClick={() => openCreate()}
            className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
          >
            <PlusIcon size={16} />
            <span>Tambah Target</span>
          </button>
        }
      />

      {goalsQuery.isLoading ? (
        <LoadingState label="Memuat target keuangan..." />
      ) : goalsQuery.isError ? (
        <ErrorState
          message={
            goalsQuery.error instanceof Error
              ? goalsQuery.error.message
              : 'Target keuangan tidak dapat dimuat.'
          }
          onRetry={() => void goalsQuery.refetch()}
        />
      ) : data ? (
        <div className="space-y-5">
          {/* Obsidian Hero */}
          <section className="obsidian-hero flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
            <div>
              <p className="text-xs font-medium text-white/70">Total Dana di Target Keuangan</p>
              <p className="tabular-nums mt-1 text-3xl font-bold text-white">
                {formatRupiah(data.totalSavedAllActive)}
              </p>
              <p className="mt-1 text-xs text-white/65">
                Setoran target tidak dihitung sebagai konsumsi di Anggaran maupun pengurang Rasio Tabungan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => openKpr()}
                className="obsidian-pill inline-flex items-center gap-1.5 px-4 text-xs font-semibold"
              >
                <HomeIcon size={15} />
                <span>Simulasi KPR</span>
              </button>
              <label className="inline-flex min-h-[40px] items-center gap-2 text-xs text-white/80">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="h-4 w-4 accent-[#3B9CFF]"
                />
                <span>Tampilkan arsip</span>
              </label>
            </div>
          </section>

          {data.goals.length === 0 ? (
            <EmptyState
              icon={<TargetIcon size={24} />}
              title="Belum ada target keuangan"
              description="Buat target seperti Dana Darurat, Tabungan Pendidikan, atau Uang Muka Rumah untuk memantau kebutuhan setoran bulanan."
              actionLabel="Buat Target Pertama"
              onAction={() => openCreate()}
            />
          ) : (
            <div className="space-y-4">
              {data.goals.map((g) => (
                <article
                  key={g.id}
                  className="surface-card space-y-3.5 p-5"
                  style={{ opacity: g.status === 'archived' ? 0.65 : 1 }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                        style={{
                          backgroundColor:
                            g.type === 'emergency'
                              ? 'var(--income-soft)'
                              : g.type === 'house'
                                ? 'var(--accent-soft)'
                                : 'var(--bg-secondary)',
                          color:
                            g.type === 'emergency'
                              ? 'var(--income)'
                              : g.type === 'house'
                                ? 'var(--accent)'
                                : 'var(--text-primary)',
                        }}
                      >
                        {g.type === 'emergency' ? (
                          <ShieldCheckIcon size={20} />
                        ) : g.type === 'house' ? (
                          <HomeIcon size={20} />
                        ) : (
                          <TargetIcon size={20} />
                        )}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-bold">{g.name}</h2>
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                          >
                            {GOAL_TYPE_LABELS[g.type]}
                          </span>
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                            style={{
                              backgroundColor:
                                g.status === 'completed'
                                  ? 'var(--income-soft)'
                                  : g.status === 'paused'
                                    ? 'var(--warning-soft)'
                                    : 'var(--accent-soft)',
                              color:
                                g.status === 'completed'
                                  ? 'var(--income)'
                                  : g.status === 'paused'
                                    ? 'var(--warning)'
                                    : 'var(--accent)',
                            }}
                          >
                            {GOAL_STATUS_LABELS[g.status]}
                          </span>
                        </div>
                        <p className="tabular-nums mt-1 text-sm font-semibold">
                          {formatRupiah(g.savedAmount)}{' '}
                          <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>
                            dari {formatRupiah(g.targetAmount)} ({g.progressPercentage}%)
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {g.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => openContribute(g)}
                          className="btn-primary px-3.5 text-xs"
                        >
                          Catat Setoran
                        </button>
                      )}
                      {g.type === 'house' && (
                        <button
                          type="button"
                          onClick={() => openKpr(g.mortgageParams)}
                          className="btn-secondary px-3 text-xs"
                        >
                          Simulasi KPR
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailGoal(g)}
                        className="btn-secondary px-3 text-xs"
                      >
                        Detail
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div
                    className="h-2.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--bg-secondary)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, g.progressPercentage)}%`,
                        backgroundColor:
                          g.status === 'completed' ? 'var(--income)' : 'var(--accent)',
                      }}
                    />
                  </div>

                  {/* Metrics Grid (FR-GOL-03 & FR-GOL-04) */}
                  <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        Sisa Target
                      </span>
                      <strong className="tabular-nums text-sm">{formatRupiah(g.remainingAmount)}</strong>
                    </div>
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        Batas Waktu
                      </span>
                      <strong className="text-sm">
                        {g.targetDate
                          ? `${formatShortDate(g.targetDate)} (${g.remainingMonths} bln)`
                          : 'Belum diatur'}
                      </strong>
                    </div>
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        Kebutuhan / Bulan
                      </span>
                      <strong className="tabular-nums text-sm">
                        {g.requiredMonthlySaving !== null
                          ? formatRupiah(g.requiredMonthlySaving)
                          : 'Sesuai kemampuan'}
                      </strong>
                    </div>
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        Proyeksi Tercapai
                      </span>
                      <strong className="text-sm">
                        {g.projectedCompletionDate
                          ? formatShortDate(g.projectedCompletionDate)
                          : 'Belum ada setoran 3 bln'}
                      </strong>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Create / Edit Goal Sheet */}
      <BottomSheet
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingGoal ? 'Ubah Target Keuangan' : 'Buat Target Keuangan'}
        footer={
          <button
            type="button"
            disabled={saveGoalMutation.isPending}
            onClick={() => saveGoalMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {saveGoalMutation.isPending ? 'Menyimpan...' : 'Simpan Target'}
          </button>
        }
      >
        <div className="space-y-4">
          {!editingGoal && (
            <div>
              <label htmlFor="g-type" className="mb-1.5 block text-sm font-medium">
                Jenis Target
              </label>
              <SelectField
                id="g-type"
                label="Jenis Target"
                value={type}
                onChange={(val) => setType(val as 'general' | 'emergency' | 'house')}
                options={[
                  { value: 'general', label: 'Tabungan Umum' },
                  { value: 'emergency', label: 'Dana Darurat' },
                  { value: 'house', label: 'Pembelian Rumah' },
                ]}
              />
            </div>
          )}

          <div>
            <label htmlFor="g-name" className="mb-1.5 block text-sm font-medium">
              Nama Target
            </label>
            <input
              id="g-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Dana Darurat 6 Bulan, DP Rumah"
              maxLength={80}
              className="input-field"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="g-amt" className="mb-1.5 block text-sm font-medium">
                Nominal Target (Rupiah)
              </label>
              <RupiahInput
                id="g-amt"
                value={targetAmount}
                onChange={setTargetAmount}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="g-date" className="mb-1.5 block text-sm font-medium">
                Tanggal Target (opsional)
              </label>
              <DatePicker
                id="g-date"
                value={targetDate}
                onChange={setTargetDate}
                allowClear
                placeholder="Pilih tanggal target"
              />
            </div>
          </div>

          <div>
            <label htmlFor="g-wallet" className="mb-1.5 block text-sm font-medium">
              Dompet Sumber Default (opsional)
            </label>
            <SelectField
              id="g-wallet"
              label="Dompet Sumber Default"
              value={sourceWalletId}
              onChange={setSourceWalletId}
              options={[
                { value: '', label: 'Tidak ditentukan' },
                ...activeWallets.map((w) => ({
                  value: w.id,
                  label: w.name,
                  meta: formatRupiah(w.balance),
                })),
              ]}
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {formError}
            </p>
          )}
        </div>
      </BottomSheet>

      {/* Add Contribution Sheet (FR-GOL-02) */}
      <BottomSheet
        open={Boolean(contribGoal)}
        onClose={() => setContribGoal(null)}
        title={`Catat Setoran: ${contribGoal?.name ?? ''}`}
        footer={
          <button
            type="button"
            disabled={contribMutation.isPending}
            onClick={() => contribMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {contribMutation.isPending ? 'Menyimpan...' : 'Simpan Setoran'}
          </button>
        }
      >
        {contribGoal && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="c-amt" className="mb-1.5 block text-sm font-medium">
                  Nominal Setoran (Rupiah)
                </label>
                <RupiahInput
                  id="c-amt"
                  value={contribAmount}
                  onChange={setContribAmount}
                  placeholder="0"
                />
              </div>
              <div>
                <label htmlFor="c-date" className="mb-1.5 block text-sm font-medium">
                  Tanggal
                </label>
                <DatePicker id="c-date" value={contribDate} onChange={setContribDate} />
              </div>
            </div>

            <label className="flex min-h-[44px] items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={linkWallet}
                onChange={(e) => setLinkWallet(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0066D6]"
              />
              <span>
                <strong className="block font-medium">Kurangi saldo dompet sumber</strong>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Saldo dompet berkurang, tetapi tidak mengurangi Rasio Tabungan atau kuota Anggaran.
                </span>
              </span>
            </label>

            {linkWallet && (
              <div>
                <label htmlFor="c-wallet" className="mb-1.5 block text-sm font-medium">
                  Dompet Sumber
                </label>
                <SelectField
                  id="c-wallet"
                  label="Dompet Sumber"
                  value={contribWalletId}
                  onChange={setContribWalletId}
                  placeholder="Pilih dompet sumber"
                  options={activeWallets.map((w) => ({
                    value: w.id,
                    label: w.name,
                    meta: formatRupiah(w.balance),
                  }))}
                />
              </div>
            )}

            {contribError && (
              <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
                {contribError}
              </p>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Goal Detail, Status & Contributions History Sheet */}
      <BottomSheet
        open={Boolean(detailGoal)}
        onClose={() => setDetailGoal(null)}
        title={detailGoal?.name ?? 'Detail Target'}
        footer={
          detailGoal && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = detailGoal;
                  setDetailGoal(null);
                  openEdit(target);
                }}
                className="btn-secondary flex-1 text-xs"
              >
                Ubah Target
              </button>
              {detailGoal.status !== 'active' && (
                <button
                  type="button"
                  onClick={() => statusMutation.mutate({ id: detailGoal.id, status: 'active' })}
                  className="btn-secondary flex-1 text-xs"
                >
                  Aktifkan
                </button>
              )}
              {detailGoal.status === 'active' && (
                <button
                  type="button"
                  onClick={() => statusMutation.mutate({ id: detailGoal.id, status: 'paused' })}
                  className="btn-secondary flex-1 text-xs"
                >
                  Jeda
                </button>
              )}
              {detailGoal.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() => statusMutation.mutate({ id: detailGoal.id, status: 'completed' })}
                  className="btn-secondary flex-1 text-xs"
                  style={{ color: 'var(--income)' }}
                >
                  Selesaikan
                </button>
              )}
              {detailGoal.status !== 'archived' && (
                <button
                  type="button"
                  onClick={() => statusMutation.mutate({ id: detailGoal.id, status: 'archived' })}
                  className="btn-secondary flex-1 text-xs"
                >
                  Arsipkan
                </button>
              )}
            </div>
          )
        }
      >
        {detailGoal && (
          <div className="space-y-4">
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Riwayat Setoran ({detailGoal.contributions.length})
            </h3>
            {detailGoal.contributions.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Belum ada setoran tercatat pada target ini.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {detailGoal.contributions.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="tabular-nums text-sm font-semibold">{formatRupiah(c.amount)}</p>
                      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {formatShortDate(c.contributedOn)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Hapus setoran"
                      disabled={deleteContribMutation.isPending}
                      onClick={() =>
                        deleteContribMutation.mutate({ goalId: detailGoal.id, contribId: c.id })
                      }
                      className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ color: 'var(--expense)' }}
                    >
                      <TrashIcon size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Simulasi KPR Sheet (FR-GOL-05) */}
      <BottomSheet
        open={kprOpen}
        onClose={() => setKprOpen(false)}
        title="Simulasi KPR Pembelian Rumah"
        footer={
          <div className="flex items-center gap-2.5">
            {kprResult && (
              <button
                type="button"
                onClick={() => {
                  const dp = kprResult.downPaymentAmount;
                  setKprOpen(false);
                  openCreate({
                    type: 'house',
                    name: 'Uang Muka Pembelian Rumah',
                    targetAmount: dp,
                  });
                }}
                className="btn-secondary inline-flex items-center gap-1.5 px-3.5 text-xs"
              >
                <CheckedIcon size={15} />
                <span>Buat Target DP</span>
              </button>
            )}
            <button
              type="button"
              disabled={kprMutation.isPending}
              onClick={() => kprMutation.mutate()}
              className="btn-primary flex-1 text-base"
            >
              {kprMutation.isPending ? 'Menghitung...' : 'Hitung Simulasi KPR'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="kpr-price" className="mb-1 block text-xs font-medium">
                Harga Rumah (Rupiah)
              </label>
              <RupiahInput
                id="kpr-price"
                value={housePrice}
                onChange={setHousePrice}
                placeholder="500.000.000"
              />
            </div>
            <div>
              <label htmlFor="kpr-dp" className="mb-1 block text-xs font-medium">
                Uang Muka / DP (%)
              </label>
              <input
                id="kpr-dp"
                type="number"
                step="1"
                min={0}
                max={90}
                value={dpPercent}
                onChange={(e) => setDpPercent(e.target.value)}
                className="input-field tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="kpr-tenor" className="mb-1 block text-xs font-medium">
                Tenor (Tahun)
              </label>
              <input
                id="kpr-tenor"
                type="number"
                min={1}
                max={35}
                value={tenorYears}
                onChange={(e) => setTenorYears(e.target.value)}
                className="input-field tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="kpr-rate" className="mb-1 block text-xs font-medium">
                Suku Bunga per Tahun (%)
              </label>
              <input
                id="kpr-rate"
                type="number"
                step="0.1"
                min={0}
                max={30}
                value={interestRate}
                onChange={(e) => setInterestRate(e.target.value)}
                className="input-field tabular-nums"
              />
            </div>
          </div>

          {kprError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {kprError}
            </p>
          )}

          {kprResult && (
            <div className="space-y-3 rounded-2xl p-4" style={{ backgroundColor: 'var(--bg-secondary)' }}>
              <div className="text-center">
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Estimasi Cicilan Bulanan ({kprResult.tenorMonths} bulan)
                </span>
                <p className="tabular-nums mt-0.5 text-2xl font-bold">
                  {formatRupiah(kprResult.monthlyInstallment)} / bln
                </p>
              </div>

              <dl className="divide-y divide-[var(--border-hairline)] text-xs">
                <div className="flex justify-between py-2">
                  <dt style={{ color: 'var(--text-secondary)' }}>Uang Muka ({kprResult.downPaymentPercent}%)</dt>
                  <dd className="tabular-nums font-semibold">{formatRupiah(kprResult.downPaymentAmount)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt style={{ color: 'var(--text-secondary)' }}>Pokok Pinjaman</dt>
                  <dd className="tabular-nums font-semibold">{formatRupiah(kprResult.loanPrincipal)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt style={{ color: 'var(--text-secondary)' }}>Total Bunga Selama Tenor</dt>
                  <dd className="tabular-nums font-semibold">{formatRupiah(kprResult.totalInterest)}</dd>
                </div>
                <div className="flex justify-between py-2">
                  <dt style={{ color: 'var(--text-secondary)' }}>Rasio terhadap Pemasukan Rata-rata</dt>
                  <dd
                    className="tabular-nums font-semibold"
                    style={{
                      color:
                        kprResult.installmentToIncomeRatio !== null &&
                        kprResult.installmentToIncomeRatio > 30
                          ? 'var(--expense)'
                          : 'var(--income)',
                    }}
                  >
                    {kprResult.installmentToIncomeRatio !== null
                      ? `${kprResult.installmentToIncomeRatio}% (rata-rata ${formatRupiah(kprResult.averageMonthlyIncome)}/bln)`
                      : 'Belum ada data pemasukan 3 bulan'}
                  </dd>
                </div>
              </dl>

              {kprResult.installmentToIncomeRatio !== null &&
                kprResult.installmentToIncomeRatio > 30 && (
                  <div
                    className="flex items-start gap-2 rounded-xl p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                  >
                    <TriangleAlertIcon size={15} className="mt-0.5 shrink-0" />
                    <span>
                      Cicilan melebihi batas sehat 30% dari rata-rata pemasukan bulanan Anda.
                    </span>
                  </div>
                )}
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
