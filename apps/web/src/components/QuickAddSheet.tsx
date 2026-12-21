import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ApiError,
  apiRequest,
  CategoryItem,
  DashboardSummary,
  TemplateItem,
  TransactionItem,
  WalletItem,
} from '../lib/api';
import { formatPlainNumber, formatRupiah, getTodayWib } from '../lib/format';
import {
  cacheUserMeta,
  enqueueOfflineTransaction,
  getCachedUserMeta,
} from '../lib/offline';
import { useAuth } from '../contexts/AuthContext';
import { useOffline } from '../contexts/OfflineContext';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from './BottomSheet';
import { DatePicker } from './DatePicker';
import { SegmentedControl } from './MotionPrimitives';
import { ReceiptAttachmentField, uploadReceiptAttachment } from './ReceiptAttachment';
import { RupiahInput } from './RupiahInput';
import { SelectField } from './SelectField';
import { BookmarkIcon, CameraIcon, DeleteKeyIcon, EyeIcon, LayersIcon, LockIcon, WifiOffIcon } from './icons';

interface QuickAddSheetProps {
  open: boolean;
  onClose: () => void;
  initialKind?: 'expense' | 'income';
  editingTransaction?: TransactionItem | null;
}

export function QuickAddSheet({
  open,
  onClose,
  initialKind = 'expense',
  editingTransaction = null,
}: QuickAddSheetProps) {
  const { user } = useAuth();
  const { isOnline, refreshQueue } = useOffline();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [kind, setKind] = useState<'expense' | 'income' | 'transfer'>(initialKind);
  const [transferScope, setTransferScope] = useState<'self' | 'family'>('self');
  const [targetMemberId, setTargetMemberId] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [walletId, setWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [adminFeeStr, setAdminFeeStr] = useState('0');
  const [occurredOn, setOccurredOn] = useState(getTodayWib());
  const [note, setNote] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState(false);
  const [visibleToFamily, setVisibleToFamily] = useState(false);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [suggestedCategoryId, setSuggestedCategoryId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cachedMeta, setCachedMeta] = useState<{
    wallets?: WalletItem[];
    categories?: CategoryItem[];
  } | null>(null);

  const walletsQuery = useQuery({
    queryKey: ['wallets', false],
    queryFn: async () => {
      const res = await apiRequest<{ wallets: WalletItem[]; totalActiveBalance: number }>(
        '/wallets?includeArchived=false'
      );
      if (user) void cacheUserMeta(user.id, { wallets: res.wallets });
      return res;
    },
    enabled: open && isOnline,
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'frequency'],
    queryFn: async () => {
      const res = await apiRequest<{ categories: CategoryItem[] }>(
        '/categories?includeArchived=false&sort=frequency'
      );
      if (user) void cacheUserMeta(user.id, { categories: res.categories });
      return res;
    },
    enabled: open && isOnline,
  });

  const templatesQuery = useQuery({
    queryKey: ['templates'],
    queryFn: () => apiRequest<{ templates: TemplateItem[] }>('/templates'),
    enabled: open && isOnline && !editingTransaction,
  });

  const transferTargetsQuery = useQuery({
    queryKey: ['family-transfer-targets'],
    queryFn: () =>
      apiRequest<{
        members: {
          id: string;
          username: string;
          displayName: string;
          role: 'admin' | 'member';
          wallets: {
            id: string;
            name: string;
            institution: string | null;
            type: string;
            isFamilyShared: boolean;
          }[];
        }[];
      }>('/family/transfer-targets'),
    enabled: open && isOnline && !editingTransaction && kind === 'transfer',
  });

  // Load offline cached metadata if offline or queries empty
  useEffect(() => {
    if (!open || !user) return;
    void getCachedUserMeta(user.id).then((meta) => {
      if (meta) setCachedMeta(meta);
    });
  }, [open, user]);

  const summaryData = queryClient.getQueryData<DashboardSummary>(['dashboard-summary']);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSuggestedCategoryId(null);
    setAttachmentFile(null);
    setRemoveExistingReceipt(false);
    setSaveAsTemplate(false);
    setTemplateName('');

    if (editingTransaction) {
      setKind(editingTransaction.kind === 'income' ? 'income' : 'expense');
      setAmountStr(String(editingTransaction.amount));
      setCategoryId(editingTransaction.categoryId);
      setWalletId(editingTransaction.walletId);
      setOccurredOn(editingTransaction.occurredOn);
      setNote(editingTransaction.note);
      setVisibleToFamily(Boolean(editingTransaction.visibleToFamily));
    } else {
      setKind(initialKind);
      setAmountStr('');
      setCategoryId('');
      setAdminFeeStr('0');
      setOccurredOn(getTodayWib());
      setNote('');
      setVisibleToFamily(false);
      if (summaryData?.defaultWalletId) {
        setWalletId(summaryData.defaultWalletId);
      }
    }
  }, [open, initialKind, editingTransaction, summaryData?.defaultWalletId]);

  const activeWallets = walletsQuery.data?.wallets ?? cachedMeta?.wallets ?? [];
  const ownActiveWallets = useMemo(
    () => activeWallets.filter((w) => w.isOwner !== false),
    [activeWallets]
  );
  const familyTargets = transferTargetsQuery.data?.members ?? [];
  const selectedFamilyMember = familyTargets.find((m) => m.id === targetMemberId) ?? familyTargets[0];
  const allCategories = categoriesQuery.data?.categories ?? cachedMeta?.categories ?? [];

  useEffect(() => {
    if (!open || editingTransaction) return;
    if (!walletId && activeWallets.length > 0) {
      setWalletId(summaryData?.defaultWalletId || activeWallets[0].id);
    }
    if (transferScope === 'self') {
      if ((!toWalletId || !ownActiveWallets.some((w) => w.id === toWalletId)) && ownActiveWallets.length > 1) {
        const other = ownActiveWallets.find((w) => w.id !== (walletId || ownActiveWallets[0].id));
        if (other) setToWalletId(other.id);
      }
    } else if (transferScope === 'family' && familyTargets.length > 0) {
      const m = familyTargets.find((x) => x.id === targetMemberId) ?? familyTargets[0];
      if (!targetMemberId && m) setTargetMemberId(m.id);
      if (m && m.wallets.length > 0 && !m.wallets.some((w) => w.id === toWalletId)) {
        setToWalletId(m.wallets[0].id);
      }
    }
  }, [
    open,
    editingTransaction,
    walletId,
    toWalletId,
    activeWallets,
    ownActiveWallets,
    summaryData?.defaultWalletId,
    transferScope,
    familyTargets,
    targetMemberId,
  ]);

  const filteredCategories = useMemo(
    () => (kind === 'transfer' ? [] : allCategories.filter((c) => c.kind === kind)),
    [allCategories, kind]
  );

  useEffect(() => {
    if (!categoryId) return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId('');
    }
  }, [filteredCategories, categoryId]);

  // FR-QCK-04: Keyword-based category suggestion
  useEffect(() => {
    if (!open || editingTransaction || !isOnline || kind === 'transfer') return;
    const trimmed = note.trim();
    if (trimmed.length < 2) {
      setSuggestedCategoryId(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ suggestedCategoryId: string | null }>(
          `/transactions/suggest-category?q=${encodeURIComponent(trimmed)}&kind=${kind}`
        );
        setSuggestedCategoryId(res.suggestedCategoryId);
      } catch {
        // Silent
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [note, kind, open, editingTransaction, isOnline]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendDigits(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setAmountStr((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const appendDigits = (d: string) => {
    setErrorMsg(null);
    setAmountStr((prev) => {
      const candidate = (prev === '0' ? '' : prev) + d;
      if (candidate.length > 12) return prev;
      return candidate.replace(/^0+/, '');
    });
  };

  const invalidateAllFinance = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['wallets'] }),
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['categories'] }),
      queryClient.invalidateQueries({ queryKey: ['templates'] }),
      queryClient.invalidateQueries({ queryKey: ['budgets'] }),
      queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
      queryClient.invalidateQueries({ queryKey: ['family-accessible-members'] }),
      queryClient.invalidateQueries({ queryKey: ['family-report'] }),
      queryClient.invalidateQueries({ queryKey: ['family-member-overview'] }),
    ]);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const numericAmount = Number(amountStr || '0');
      if (!numericAmount || numericAmount <= 0) {
        throw new Error('Masukkan nominal lebih dari Rp 0.');
      }
      if (!walletId) throw new Error('Pilih dompet terlebih dahulu.');

      let uploadedReceiptId: string | undefined;
      if (attachmentFile) {
        if (!navigator.onLine) {
          throw new Error(
            'Lampiran bukti/invoice hanya bisa diunggah saat online. Hapus lampiran jika ingin menyimpan offline.'
          );
        }
        const uploaded = await uploadReceiptAttachment(attachmentFile);
        uploadedReceiptId = uploaded.id;
      }

      if (kind === 'transfer') {
        if (!toWalletId) throw new Error('Pilih dompet tujuan transfer.');
        const adminFee = Math.max(0, Math.trunc(Number(adminFeeStr.replace(/[^\d]/g, '') || '0')));

        if (transferScope === 'family') {
          await apiRequest('/transactions/family-transfer', {
            method: 'POST',
            body: JSON.stringify({
              fromWalletId: walletId,
              toWalletId,
              amount: numericAmount,
              adminFee,
              occurredOn,
              note,
              ...(uploadedReceiptId ? { receiptId: uploadedReceiptId } : {}),
              ...(user?.role === 'admin' ? { visibleToFamily } : {}),
            }),
          });
        } else {
          if (walletId === toWalletId) {
            throw new Error('Dompet asal dan dompet tujuan harus berbeda.');
          }
          await apiRequest('/transactions/transfer', {
            method: 'POST',
            body: JSON.stringify({
              fromWalletId: walletId,
              toWalletId,
              amount: numericAmount,
              adminFee,
              occurredOn,
              note,
              ...(uploadedReceiptId ? { receiptId: uploadedReceiptId } : {}),
              ...(user?.role === 'admin' ? { visibleToFamily } : {}),
            }),
          });
        }
        return {
          transaction: null as TransactionItem | null,
          isEdit: false,
          savedOffline: false,
          isTransfer: true,
          amount: numericAmount,
        };
      }

      if (!categoryId) throw new Error('Pilih kategori terlebih dahulu.');

      if (editingTransaction) {
        const res = await apiRequest<{ transaction: TransactionItem }>(
          `/transactions/${editingTransaction.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              kind,
              amount: numericAmount,
              occurredOn,
              walletId,
              categoryId,
              note,
              ...(uploadedReceiptId
                ? { receiptId: uploadedReceiptId }
                : removeExistingReceipt
                  ? { receiptId: null }
                  : {}),
              ...(user?.role === 'admin' ? { visibleToFamily } : {}),
            }),
          }
        );
        return { transaction: res.transaction, isEdit: true, savedOffline: false, amount: numericAmount };
      }

      const clientId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const selectedWallet = activeWallets.find((w) => w.id === walletId);
      const selectedCategory = filteredCategories.find((c) => c.id === categoryId);

      // PRD 9.4: Save offline to IndexedDB when offline or network fails
      const saveOfflineFallback = async () => {
        if (!user) throw new Error('Sesi pengguna tidak ditemukan.');
        await enqueueOfflineTransaction({
          clientId,
          userId: user.id,
          kind,
          amount: numericAmount,
          occurredOn,
          walletId,
          walletName: selectedWallet?.name ?? 'Dompet',
          categoryId,
          categoryName: selectedCategory?.name ?? 'Kategori',
          note,
          createdAt: new Date().toISOString(),
        });
        await refreshQueue();
        return {
          transaction: null as TransactionItem | null,
          isEdit: false,
          savedOffline: true,
          amount: numericAmount,
        };
      };

      if (!navigator.onLine) {
        return saveOfflineFallback();
      }

      try {
        const res = await apiRequest<{ transaction: TransactionItem }>('/transactions', {
          method: 'POST',
          body: JSON.stringify({
            kind,
            amount: numericAmount,
            occurredOn,
            walletId,
            categoryId,
            note,
            clientId,
            ...(uploadedReceiptId ? { receiptId: uploadedReceiptId } : {}),
            ...(user?.role === 'admin' ? { visibleToFamily } : {}),
          }),
        });

        if (saveAsTemplate) {
          const finalName = templateName.trim() || note.trim() || selectedCategory?.name || 'Template';
          await apiRequest('/templates', {
            method: 'POST',
            body: JSON.stringify({
              name: finalName,
              kind,
              amount: numericAmount,
              walletId,
              categoryId,
              note,
            }),
          }).catch(() => {});
        }

        return { transaction: res.transaction, isEdit: false, savedOffline: false, amount: numericAmount };
      } catch (err) {
        if (err instanceof ApiError && err.code === 'NETWORK_ERROR') {
          return saveOfflineFallback();
        }
        throw err;
      }
    },
    onSuccess: async (result) => {
      onClose();
      if (result.savedOffline) {
        showToast({
          message: `Disimpan offline (${formatRupiah(result.amount ?? 0)}). Akan otomatis terkirim saat koneksi kembali.`,
        });
        return;
      }

      await invalidateAllFinance();

      if ('isTransfer' in result && result.isTransfer) {
        showToast({ message: `Transfer ${formatRupiah(result.amount ?? 0)} berhasil dicatat.` });
        return;
      }

      if (result.isEdit) {
        showToast({ message: 'Perubahan transaksi disimpan.' });
      } else if (result.transaction) {
        const trx = result.transaction;
        showToast({
          message: `${trx.kind === 'income' ? 'Pemasukan' : 'Pengeluaran'} ${formatRupiah(trx.amount)} tercatat.`,
          actionLabel: 'Urungkan',
          durationMs: 10000,
          onAction: async () => {
            await apiRequest(`/transactions/${trx.id}`, { method: 'DELETE' });
            await invalidateAllFinance();
            showToast({ message: 'Transaksi dibatalkan.' });
          },
        });
      }
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyimpan transaksi.'
      );
    },
  });

  const quickTemplateMutation = useMutation({
    mutationFn: async (tpl: TemplateItem) => {
      const res = await apiRequest<{ transaction: TransactionItem }>('/transactions', {
        method: 'POST',
        body: JSON.stringify({
          kind: tpl.kind,
          amount: tpl.amount,
          occurredOn: getTodayWib(),
          walletId: tpl.walletId,
          categoryId: tpl.categoryId,
          note: tpl.note || tpl.name,
        }),
      });
      return res.transaction;
    },
    onSuccess: async (transaction) => {
      await invalidateAllFinance();
      onClose();
      showToast({
        message: `Template tercatat: ${formatRupiah(transaction.amount)}.`,
        actionLabel: 'Urungkan',
        durationMs: 10000,
        onAction: async () => {
          await apiRequest(`/transactions/${transaction.id}`, { method: 'DELETE' });
          await invalidateAllFinance();
          showToast({ message: 'Transaksi dibatalkan.' });
        },
      });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menggunakan template.');
    },
  });

  const numericAmount = Number(amountStr || '0');
  const usableTemplates = (templatesQuery.data?.templates ?? []).filter(
    (t) => !t.wallet.isArchived && !t.category.isArchived
  );

  const suggestedCategory = suggestedCategoryId
    ? filteredCategories.find((c) => c.id === suggestedCategoryId)
    : null;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editingTransaction ? 'Ubah Transaksi' : 'Tambah Transaksi'}
      footer={
        <div className="flex items-center gap-2.5">
          {!editingTransaction && (
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate('/pindai-struk');
              }}
              className="btn-secondary inline-flex items-center gap-2 px-3.5 text-sm"
            >
              <CameraIcon size={18} />
              <span className="hidden sm:inline">Pindai Struk</span>
            </button>
          )}
          <button
            type="button"
            disabled={
              saveMutation.isPending ||
              numericAmount <= 0 ||
              !walletId ||
              (kind === 'transfer' ? !toWalletId || walletId === toWalletId : !categoryId)
            }
            onClick={() => saveMutation.mutate()}
            className="btn-primary flex-1 text-base"
          >
            {saveMutation.isPending
              ? 'Menyimpan...'
              : editingTransaction
                ? 'Simpan Perubahan'
                : kind === 'transfer'
                  ? 'Catat Transfer'
                  : !isOnline
                    ? 'Simpan Offline'
                    : 'Simpan Transaksi'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {!isOnline && !editingTransaction && (
          <div
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-medium"
            style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
          >
            <WifiOffIcon size={16} className="shrink-0" />
            <span>
              Mode offline aktif. Transaksi disimpan di perangkat dan otomatis disinkronkan saat
              koneksi kembali.
            </span>
          </div>
        )}

        {/* Fluid Spring Segmented Control */}
        <SegmentedControl
          layoutId="quick-add-kind-pill"
          ariaLabel="Jenis transaksi"
          variant="obsidian"
          value={kind}
          onChange={setKind}
          options={
            editingTransaction
              ? [
                  { value: 'expense', label: 'Pengeluaran' },
                  { value: 'income', label: 'Pemasukan' },
                ]
              : [
                  { value: 'expense', label: 'Pengeluaran' },
                  { value: 'income', label: 'Pemasukan' },
                  { value: 'transfer', label: 'Transfer' },
                ]
          }
        />

        {/* Templates */}
        {!editingTransaction && usableTemplates.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Catat cepat dari template (1 ketukan)
            </p>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {usableTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={quickTemplateMutation.isPending}
                  onClick={() => quickTemplateMutation.mutate(tpl)}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-left text-xs font-medium transition-opacity hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <BookmarkIcon size={14} color="var(--accent)" />
                  <span>{tpl.name}</span>
                  <span className="tabular-nums font-semibold">{formatRupiah(tpl.amount)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Amount Display + Custom Numpad */}
        <div className="surface-tile px-4 py-3 text-right">
          <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
            Nominal (Rupiah)
          </span>
          <div className="tabular-nums mt-0.5 text-3xl font-bold tracking-tight">
            Rp {formatPlainNumber(numericAmount)}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2" aria-label="Papan angka nominal">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0'].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => appendDigits(key)}
              className="tabular-nums flex h-12 items-center justify-center rounded-xl text-lg font-semibold transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
              }}
            >
              {key}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setAmountStr((prev) => prev.slice(0, -1))}
            aria-label="Hapus digit terakhir"
            className="flex h-12 items-center justify-center rounded-xl transition-transform active:scale-95"
            style={{
              backgroundColor: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
            }}
          >
            <DeleteKeyIcon size={20} />
          </button>
        </div>

        {/* Category Chips (hidden on transfer) */}
        {kind !== 'transfer' ? (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Kategori
            </span>
            {suggestedCategory && suggestedCategory.id !== categoryId && (
              <button
                type="button"
                onClick={() => setCategoryId(suggestedCategory.id)}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <LayersIcon size={13} />
                <span>Saran: {suggestedCategory.name}</span>
              </button>
            )}
          </div>

          {categoriesQuery.isLoading && filteredCategories.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Memuat daftar kategori...
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {filteredCategories.map((cat) => {
                const selected = categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setCategoryId(cat.id);
                      setErrorMsg(null);
                    }}
                    className="min-h-[40px] rounded-full px-3.5 text-sm font-medium transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--bg-obsidian)' : 'var(--bg-secondary)',
                      color: selected ? '#FFFFFF' : 'var(--text-primary)',
                    }}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        ) : (
          <div className="space-y-3">
            {familyTargets.length > 0 && (
              <SegmentedControl
                layoutId="transfer-scope-pill"
                ariaLabel="Tujuan transfer"
                variant="obsidian"
                value={transferScope}
                onChange={(next) => {
                  setTransferScope(next);
                  setToWalletId('');
                }}
                options={[
                  { value: 'self', label: 'Dompet Sendiri' },
                  { value: 'family', label: 'Kirim ke Anggota' },
                ]}
              />
            )}

            {transferScope === 'family' && familyTargets.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="quick-target-member"
                    className="mb-1 block text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Anggota Penerima
                  </label>
                  <SelectField
                    id="quick-target-member"
                    label="Anggota Penerima"
                    value={selectedFamilyMember?.id ?? ''}
                    onChange={(mId) => {
                      setTargetMemberId(mId);
                      const m = familyTargets.find((x) => x.id === mId);
                      setToWalletId(m?.wallets[0]?.id ?? '');
                    }}
                    options={familyTargets.map((m) => ({
                      value: m.id,
                      label: m.displayName,
                      meta: `@${m.username}`,
                    }))}
                  />
                </div>
                <div>
                  <label
                    htmlFor="quick-to-wallet"
                    className="mb-1 block text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Rekening / Dompet Tujuan
                  </label>
                  <SelectField
                    id="quick-to-wallet"
                    label="Rekening / Dompet Tujuan"
                    value={toWalletId}
                    onChange={setToWalletId}
                    placeholder="Pilih rekening anggota"
                    options={(selectedFamilyMember?.wallets ?? []).map((w) => ({
                      value: w.id,
                      label: w.name,
                      meta: w.institution ?? undefined,
                    }))}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="quick-to-wallet"
                  className="mb-1 block text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Dompet Tujuan
                </label>
                <SelectField
                  id="quick-to-wallet"
                  label="Dompet Tujuan"
                  value={toWalletId}
                  onChange={setToWalletId}
                  placeholder="Pilih dompet tujuan"
                  options={ownActiveWallets.map((w) => ({
                    value: w.id,
                    label: w.institution ? `${w.name} (${w.institution})` : w.name,
                    meta: formatRupiah(w.balance),
                  }))}
                />
              </div>
            )}

            <div>
              <label
                htmlFor="quick-admin-fee"
                className="mb-1 block text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Biaya Admin Bank (opsional, Rp)
              </label>
              <RupiahInput
                id="quick-admin-fee"
                value={adminFeeStr}
                onChange={setAdminFeeStr}
                placeholder="0"
              />
            </div>
          </div>
        )}

        {/* Wallet + Date */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="quick-wallet"
              className="mb-1 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Dompet
            </label>
            <SelectField
              id="quick-wallet"
              label="Dompet"
              value={walletId}
              onChange={setWalletId}
              placeholder="Pilih dompet"
              options={activeWallets.map((w) => ({
                value: w.id,
                label: w.name,
                meta: formatRupiah(w.balance),
              }))}
            />
          </div>
          <div>
            <label
              htmlFor="quick-date"
              className="mb-1 block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Tanggal
            </label>
            <DatePicker id="quick-date" value={occurredOn} onChange={setOccurredOn} />
          </div>
        </div>

        {/* Note */}
        <div>
          <label
            htmlFor="quick-note"
            className="mb-1 block text-xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            Catatan (opsional)
          </label>
          <input
            id="quick-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Contoh: Makan siang, token listrik"
            maxLength={300}
            className="input-field"
          />
        </div>

        {/* Optional Receipt / Invoice Attachment */}
        {isOnline && (
          <ReceiptAttachmentField
            file={attachmentFile}
            onFileChange={(f) => {
              setAttachmentFile(f);
              if (f) setRemoveExistingReceipt(false);
            }}
            existingReceiptId={removeExistingReceipt ? null : editingTransaction?.receiptId ?? null}
            existingMimeType={removeExistingReceipt ? null : editingTransaction?.receiptMimeType ?? null}
            onRemoveExisting={() => setRemoveExistingReceipt(true)}
            disabled={saveMutation.isPending}
          />
        )}

        {/* Admin per-transaction visibility option */}
        {user?.role === 'admin' && (
          <div
            className="flex items-center justify-between gap-3 rounded-2xl p-3.5"
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: visibleToFamily ? 'var(--accent-soft)' : 'var(--bg-surface-solid)',
                  color: visibleToFamily ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {visibleToFamily ? <EyeIcon size={16} /> : <LockIcon size={16} />}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold">Keluarga boleh lihat transaksi ini</p>
                <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  {visibleToFamily
                    ? 'Tampil di halaman Transaksi anggota keluarga (hanya lihat).'
                    : 'Pribadi. Hanya terlihat oleh Admin.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={visibleToFamily}
              aria-label="Keluarga boleh lihat transaksi ini"
              onClick={() => setVisibleToFamily((v) => !v)}
              className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors"
              style={{
                backgroundColor: visibleToFamily ? 'var(--accent)' : 'var(--bg-surface-solid)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  visibleToFamily ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        )}

        {!editingTransaction && isOnline && kind !== 'transfer' && (
          <div className="space-y-2 pt-1">
            <label className="inline-flex min-h-[44px] items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={saveAsTemplate}
                onChange={(e) => setSaveAsTemplate(e.target.checked)}
                className="h-4 w-4 accent-[#0066D6]"
              />
              <span>Simpan juga sebagai Template Transaksi</span>
            </label>
            {saveAsTemplate && (
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Nama template (contoh: Kopi pagi, Bensin)"
                maxLength={60}
                className="input-field"
              />
            )}
          </div>
        )}

        {errorMsg && (
          <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
            {errorMsg}
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
