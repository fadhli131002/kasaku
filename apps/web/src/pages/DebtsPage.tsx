import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest, DebtItemDTO, DebtsListResponse, WalletItem } from '../lib/api';
import { formatRupiah, formatShortDate, getTodayWib } from '../lib/format';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { DatePicker } from '../components/DatePicker';
import { ReceiptAttachmentField, uploadReceiptAttachment } from '../components/ReceiptAttachment';
import { RupiahInput } from '../components/RupiahInput';
import { SelectField } from '../components/SelectField';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { SegmentedControl } from '../components/MotionPrimitives';
import { PageHeader } from '../components/PageHeader';
import {
  ArrowNarrowDownIcon,
  ArrowNarrowUpIcon,
  HandHeartIcon,
  PlusIcon,
  TrashIcon,
} from '../components/icons';

export function DebtsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [directionFilter, setDirectionFilter] = useState<'all' | 'payable' | 'receivable'>('all');
  const [showPaid, setShowPaid] = useState(false);

  // Create form
  const [createOpen, setCreateOpen] = useState(false);
  const [direction, setDirection] = useState<'payable' | 'receivable'>('payable');
  const [counterparty, setCounterparty] = useState('');
  const [principal, setPrincipal] = useState('');
  const [startDate, setStartDate] = useState(getTodayWib());
  const [dueDate, setDueDate] = useState('');
  const [monthlyInstallment, setMonthlyInstallment] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Payment sheet
  const [payDebt, setPayDebt] = useState<DebtItemDTO | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getTodayWib());
  const [linkWallet, setLinkWallet] = useState(true);
  const [payWalletId, setPayWalletId] = useState('');
  const [payProofFile, setPayProofFile] = useState<File | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  // Detail sheet
  const [detailDebt, setDetailDebt] = useState<DebtItemDTO | null>(null);

  const debtsQuery = useQuery({
    queryKey: ['debts'],
    queryFn: () => apiRequest<DebtsListResponse>('/debts'),
  });

  const walletsQuery = useQuery({
    queryKey: ['wallets', false],
    queryFn: () => apiRequest<{ wallets: WalletItem[] }>('/wallets?includeArchived=false'),
  });

  const activeWallets = walletsQuery.data?.wallets ?? [];

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['debts'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['wallets'] }),
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['financial-health'] }),
      queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
    ]);
  };

  const openCreate = (dir: 'payable' | 'receivable' = 'payable') => {
    setDirection(dir);
    setCounterparty('');
    setPrincipal('');
    setStartDate(getTodayWib());
    setDueDate('');
    setMonthlyInstallment('');
    setInterestRate('');
    setNote('');
    setFormError(null);
    setCreateOpen(true);
  };

  const openPay = (d: DebtItemDTO) => {
    setPayDebt(d);
    const suggested = d.monthlyInstallment
      ? Math.min(d.monthlyInstallment, d.remainingAmount)
      : d.remainingAmount;
    setPayAmount(String(suggested));
    setPayDate(getTodayWib());
    setLinkWallet(true);
    setPayWalletId(activeWallets[0]?.id ?? '');
    setPayProofFile(null);
    setPayError(null);
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const p = Math.trunc(Number(principal.replace(/[^\d]/g, '') || '0'));
      if (!counterparty.trim()) throw new Error('Nama pihak wajib diisi.');
      if (p <= 0) throw new Error('Nominal pokok harus lebih dari Rp 0.');
      if (dueDate && startDate && dueDate < startDate) {
        throw new Error(
          direction === 'payable'
            ? 'Tanggal akhir tidak boleh sebelum tanggal mulai.'
            : 'Tanggal jatuh tempo tidak boleh sebelum tanggal mulai.'
        );
      }

      const inst = monthlyInstallment.trim()
        ? Math.trunc(Number(monthlyInstallment.replace(/[^\d]/g, '')))
        : null;
      const rate = interestRate.trim() ? Number(interestRate) : null;

      return apiRequest('/debts', {
        method: 'POST',
        body: JSON.stringify({
          direction,
          counterparty: counterparty.trim(),
          principal: p,
          startDate,
          dueDate: dueDate || null,
          monthlyInstallment: inst && inst > 0 ? inst : null,
          interestRate: rate !== null && !Number.isNaN(rate) ? rate : null,
          note: note.trim(),
        }),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setCreateOpen(false);
      showToast({
        message: direction === 'payable' ? 'Catatan utang ditambahkan.' : 'Catatan piutang ditambahkan.',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyimpan catatan.'
      );
    },
  });

  const payMutation = useMutation({
    mutationFn: async () => {
      if (!payDebt) return;
      const amt = Math.trunc(Number(payAmount.replace(/[^\d]/g, '') || '0'));
      if (amt <= 0) throw new Error('Nominal pembayaran harus lebih dari Rp 0.');
      let uploadedReceiptId: string | undefined;
      if (linkWallet && payProofFile) {
        const uploaded = await uploadReceiptAttachment(payProofFile);
        uploadedReceiptId = uploaded.id;
      }
      return apiRequest<{ status: string }>(`/debts/${payDebt.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: amt,
          paidOn: payDate,
          linkWalletTransaction: linkWallet,
          walletId: linkWallet ? payWalletId : undefined,
          ...(uploadedReceiptId ? { receiptId: uploadedReceiptId } : {}),
        }),
      });
    },
    onSuccess: async (res) => {
      await invalidate();
      setPayDebt(null);
      showToast({
        message:
          res?.status === 'paid'
            ? 'Pembayaran tercatat dan status otomatis menjadi Lunas.'
            : 'Pembayaran tercatat.',
      });
    },
    onError: (err) => {
      setPayError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal mencatat pembayaran.'
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/debts/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await invalidate();
      setDetailDebt(null);
      showToast({ message: 'Catatan utang/piutang dihapus.' });
    },
  });

  const filteredDebts = useMemo(() => {
    const all = debtsQuery.data?.debts ?? [];
    return all.filter((d) => {
      if (!showPaid && d.status === 'paid') return false;
      if (directionFilter !== 'all' && d.direction !== directionFilter) return false;
      return true;
    });
  }, [debtsQuery.data?.debts, directionFilter, showPaid]);

  const summary = debtsQuery.data?.summary;

  return (
    <div className="pb-6">
      <PageHeader
        title="Utang & Piutang"
        subtitle="Catat kewajiban, tagihan, riwayat cicilan, dan batas waktunya."
        backTo="/lainnya"
        action={
          <button
            type="button"
            onClick={() => openCreate('payable')}
            className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
          >
            <PlusIcon size={16} />
            <span>Catat Baru</span>
          </button>
        }
      />

      {debtsQuery.isLoading ? (
        <LoadingState label="Memuat catatan utang dan piutang..." />
      ) : debtsQuery.isError ? (
        <ErrorState
          message={
            debtsQuery.error instanceof Error
              ? debtsQuery.error.message
              : 'Data utang dan piutang tidak dapat dimuat.'
          }
          onRetry={() => void debtsQuery.refetch()}
        />
      ) : summary ? (
        <div className="space-y-5">
          {/* Summary Hero (FR-DBT-05) */}
          <section className="obsidian-hero p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-white/65">Total Utang Aktif (Kewajiban)</p>
                <p className="tabular-nums mt-1 text-2xl font-bold text-[#FF6961]">
                  {formatRupiah(summary.totalActivePayable)}
                </p>
              </div>
              <div>
                <p className="text-xs text-white/65">Total Piutang Aktif (Tagihan)</p>
                <p className="tabular-nums mt-1 text-2xl font-bold text-[#34D369]">
                  {formatRupiah(summary.totalActiveReceivable)}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/10 pt-3.5 text-xs text-white/75">
              <span>
                Berakhir / jatuh tempo 30 hari ke depan:{' '}
                <strong className="text-white">{summary.dueSoonCount}</strong>
              </span>
              <span>
                Lewat batas:{' '}
                <strong style={{ color: summary.overdueCount > 0 ? '#FF6961' : '#FFFFFF' }}>
                  {summary.overdueCount}
                </strong>
              </span>
            </div>
          </section>

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              layoutId="debts-direction-pill"
              ariaLabel="Filter utang piutang"
              value={directionFilter}
              onChange={setDirectionFilter}
              variant="obsidian"
              className="w-full sm:w-72"
              options={[
                { value: 'all', label: 'Semua' },
                { value: 'payable', label: 'Utang' },
                { value: 'receivable', label: 'Piutang' },
              ]}
            />

            <label className="inline-flex min-h-[40px] items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={showPaid}
                onChange={(e) => setShowPaid(e.target.checked)}
                className="h-4 w-4 accent-[#0066D6]"
              />
              <span>Tampilkan yang sudah lunas</span>
            </label>
          </div>

          {filteredDebts.length === 0 ? (
            <EmptyState
              icon={<HandHeartIcon size={24} />}
              title="Belum ada catatan aktif"
              description="Catat utang atau piutang agar sisa tagihan dan tanggal pelunasan selalu terpantau."
              actionLabel="Tambah Catatan"
              onAction={() => openCreate(directionFilter === 'receivable' ? 'receivable' : 'payable')}
            />
          ) : (
            <div className="space-y-3">
              {filteredDebts.map((d) => {
                const pct = d.principal > 0 ? Math.min(100, Math.round((d.paidAmount / d.principal) * 100)) : 0;
                const isPayable = d.direction === 'payable';
                return (
                  <article key={d.id} className="surface-card space-y-3 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <span
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                          style={{
                            backgroundColor: isPayable ? 'var(--expense-soft)' : 'var(--income-soft)',
                            color: isPayable ? 'var(--expense)' : 'var(--income)',
                          }}
                        >
                          {isPayable ? <ArrowNarrowUpIcon size={18} /> : <ArrowNarrowDownIcon size={18} />}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-bold">{d.counterparty}</h2>
                            <span
                              className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                              style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
                            >
                              {isPayable ? 'Utang' : 'Piutang'}
                            </span>
                            {d.status === 'paid' && (
                              <span
                                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                                style={{ backgroundColor: 'var(--income-soft)', color: 'var(--income)' }}
                              >
                                Lunas
                              </span>
                            )}
                            {d.isOverdue && (
                              <span
                                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                                style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
                              >
                                {isPayable ? 'Lewat Tanggal Akhir' : 'Terlambat'}
                              </span>
                            )}
                            {d.isDueSoon && !d.isOverdue && (
                              <span
                                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                                style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                              >
                                {isPayable ? 'Segera Berakhir' : 'Segera Jatuh Tempo'}
                              </span>
                            )}
                          </div>
                          <p className="tabular-nums mt-1 text-sm font-semibold">
                            Sisa {formatRupiah(d.remainingAmount)}{' '}
                            <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>
                              dari {formatRupiah(d.principal)} ({pct}% lunas)
                            </span>
                          </p>
                          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {isPayable
                              ? `Mulai ${formatShortDate(d.startDate)} · ${
                                  d.dueDate ? `Akhir ${formatShortDate(d.dueDate)}` : 'Tanpa tanggal akhir'
                                }`
                              : d.dueDate
                                ? `Jatuh tempo: ${formatShortDate(d.dueDate)}`
                                : 'Tanpa jatuh tempo'}
                            {d.monthlyInstallment ? ` · Cicilan ${formatRupiah(d.monthlyInstallment)}/bln` : ''}
                            {d.interestRate !== null ? ` · Info bunga ${d.interestRate}%` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {d.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => openPay(d)}
                            className="btn-primary px-3.5 text-xs"
                          >
                            {isPayable ? 'Bayar' : 'Terima'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailDebt(d)}
                          className="btn-secondary px-3 text-xs"
                        >
                          Detail
                        </button>
                      </div>
                    </div>

                    <div
                      className="h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-secondary)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: d.status === 'paid' ? 'var(--income)' : 'var(--accent)',
                        }}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Create Debt Sheet */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Catat Utang atau Piutang"
        footer={
          <button
            type="button"
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {createMutation.isPending ? 'Menyimpan...' : 'Simpan Catatan'}
          </button>
        }
      >
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Arah catatan"
            className="grid grid-cols-2 gap-1 rounded-2xl p-1"
            style={{ backgroundColor: 'var(--bg-secondary)' }}
          >
            {(['payable', 'receivable'] as const).map((dir) => {
              const active = direction === dir;
              return (
                <button
                  key={dir}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDirection(dir)}
                  className="min-h-[40px] rounded-xl text-sm font-semibold"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {dir === 'payable' ? 'Utang (Kewajiban)' : 'Piutang (Tagihan)'}
                </button>
              );
            })}
          </div>

          <div>
            <label htmlFor="d-party" className="mb-1 block text-sm font-medium">
              {direction === 'payable' ? 'Nama Pemberi Pinjaman / Bank' : 'Nama Pihak yang Berutang'}
            </label>
            <input
              id="d-party"
              type="text"
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              placeholder="Contoh: Bank Mandiri, Kak Budi"
              className="input-field"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="d-principal" className="mb-1 block text-sm font-medium">
                Nominal Pokok (Rupiah)
              </label>
              <RupiahInput
                id="d-principal"
                value={principal}
                onChange={setPrincipal}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="d-installment" className="mb-1 block text-sm font-medium">
                Cicilan Bulanan (opsional)
              </label>
              <RupiahInput
                id="d-installment"
                value={monthlyInstallment}
                onChange={setMonthlyInstallment}
                placeholder="Untuk rasio cicilan"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="d-start" className="mb-1 block text-sm font-medium">
                Tanggal Mulai
              </label>
              <DatePicker id="d-start" value={startDate} onChange={setStartDate} />
            </div>
            <div>
              <label htmlFor="d-due" className="mb-1 block text-sm font-medium">
                {direction === 'payable'
                  ? 'Tanggal Akhir (opsional)'
                  : 'Tanggal Jatuh Tempo (opsional)'}
              </label>
              <DatePicker
                id="d-due"
                value={dueDate}
                onChange={setDueDate}
                allowClear
                placeholder={direction === 'payable' ? 'Pilih tanggal akhir' : 'Pilih jatuh tempo'}
              />
            </div>
          </div>

          <div>
            <label htmlFor="d-rate" className="mb-1 block text-sm font-medium">
              Suku Bunga % per Tahun (opsional, hanya informasi)
            </label>
            <input
              id="d-rate"
              type="number"
              step="0.1"
              value={interestRate}
              onChange={(e) => setInterestRate(e.target.value)}
              placeholder="Tidak dihitung otomatis"
              className="input-field tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="d-note" className="mb-1 block text-sm font-medium">
              Catatan (opsional)
            </label>
            <input
              id="d-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
              className="input-field"
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {formError}
            </p>
          )}
        </div>
      </BottomSheet>

      {/* Record Payment Sheet (FR-DBT-03 & FR-DBT-04) */}
      <BottomSheet
        open={Boolean(payDebt)}
        onClose={() => setPayDebt(null)}
        title={
          payDebt?.direction === 'payable'
            ? `Bayar Utang: ${payDebt.counterparty}`
            : `Terima Piutang: ${payDebt?.counterparty ?? ''}`
        }
        footer={
          <button
            type="button"
            disabled={payMutation.isPending}
            onClick={() => payMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {payMutation.isPending ? 'Menyimpan...' : 'Simpan Pembayaran'}
          </button>
        }
      >
        {payDebt && (
          <div className="space-y-4">
            <div className="rounded-2xl p-3.5 text-sm" style={{ backgroundColor: 'var(--bg-secondary)' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Sisa saat ini</span>
              <p className="tabular-nums text-xl font-bold">{formatRupiah(payDebt.remainingAmount)}</p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="p-amt" className="mb-1 block text-sm font-medium">
                  Nominal Pembayaran (Rupiah)
                </label>
                <RupiahInput
                  id="p-amt"
                  value={payAmount}
                  onChange={setPayAmount}
                  placeholder="0"
                />
              </div>
              <div>
                <label htmlFor="p-date" className="mb-1 block text-sm font-medium">
                  Tanggal
                </label>
                <DatePicker id="p-date" value={payDate} onChange={setPayDate} />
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
                <strong className="block font-medium">
                  Hubungkan dengan transaksi pada dompet
                </strong>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {payDebt.direction === 'payable'
                    ? 'Otomatis membuat transaksi pengeluaran pada dompet terpilih.'
                    : 'Otomatis membuat transaksi pemasukan pada dompet terpilih.'}
                </span>
              </span>
            </label>

            {linkWallet && (
              <>
                <div>
                  <label htmlFor="p-wallet" className="mb-1 block text-sm font-medium">
                    Dompet
                  </label>
                  <SelectField
                    id="p-wallet"
                    label="Dompet"
                    value={payWalletId}
                    onChange={setPayWalletId}
                    placeholder="Pilih dompet"
                    options={activeWallets.map((w) => ({
                      value: w.id,
                      label: w.name,
                      meta: formatRupiah(w.balance),
                    }))}
                  />
                </div>
                <ReceiptAttachmentField
                  file={payProofFile}
                  onFileChange={setPayProofFile}
                  disabled={payMutation.isPending}
                  label="Bukti Bayar / Struk / Invoice (opsional)"
                />
              </>
            )}

            {payError && (
              <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
                {payError}
              </p>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Detail & Payment History Sheet */}
      <BottomSheet
        open={Boolean(detailDebt)}
        onClose={() => setDetailDebt(null)}
        title={detailDebt?.counterparty ?? 'Detail'}
        footer={
          detailDebt && (
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(detailDebt.id)}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
              style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
            >
              <TrashIcon size={16} />
              <span>Hapus Catatan Ini</span>
            </button>
          )
        }
      >
        {detailDebt && (
          <div className="space-y-4">
            <dl className="divide-y divide-[var(--border-hairline)] text-sm">
              <div className="flex justify-between py-2.5">
                <dt style={{ color: 'var(--text-secondary)' }}>Mulai</dt>
                <dd className="font-medium">{formatShortDate(detailDebt.startDate)}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt style={{ color: 'var(--text-secondary)' }}>
                  {detailDebt.direction === 'payable' ? 'Tanggal Akhir' : 'Jatuh Tempo'}
                </dt>
                <dd className="font-medium">
                  {detailDebt.dueDate ? formatShortDate(detailDebt.dueDate) : 'Tidak ditentukan'}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt style={{ color: 'var(--text-secondary)' }}>Catatan</dt>
                <dd className="text-right font-medium">{detailDebt.note || 'Tanpa catatan'}</dd>
              </div>
            </dl>

            <div>
              <h3 className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Riwayat Pembayaran ({detailDebt.payments.length})
              </h3>
              {detailDebt.payments.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  Belum ada pembayaran tercatat.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)] text-sm">
                  {detailDebt.payments.map((p) => (
                    <li key={p.id} className="flex justify-between py-2.5">
                      <span>{formatShortDate(p.paidOn)}</span>
                      <span className="tabular-nums font-semibold">{formatRupiah(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
