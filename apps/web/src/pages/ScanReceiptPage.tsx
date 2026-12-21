import React, { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ApiError,
  apiRequest,
  CategoryItem,
  ReceiptListResponse,
  ReceiptRecord,
  ReceiptUploadResponse,
  WalletItem,
} from '../lib/api';
import { formatRupiah, getTodayWib } from '../lib/format';
import { compressReceiptImage } from '../lib/imageCompress';
import { enqueueOfflineReceipt } from '../lib/offline';
import { useAuth } from '../contexts/AuthContext';
import { useOffline } from '../contexts/OfflineContext';
import { useToast } from '../contexts/ToastContext';
import { DatePicker } from '../components/DatePicker';
import { PageHeader } from '../components/PageHeader';
import { RupiahInput } from '../components/RupiahInput';
import { SelectField } from '../components/SelectField';
import {
  CameraIcon,
  CheckedIcon,
  ClockIcon,
  EyeIcon,
  LockIcon,
  RefreshIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  UploadIcon,
} from '../components/icons';

const CONSENT_KEY = 'kk_receipt_vision_consent_v1';
const LOW_CONFIDENCE_THRESHOLD = 0.75;

export function ScanReceiptPage() {
  const { user } = useAuth();
  const { isOnline, pendingReceipts, refreshQueue, syncNow } = useOffline();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const [consented, setConsented] = useState(() => localStorage.getItem(CONSENT_KEY) === '1');
  const [processing, setProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Active review receipt state (FR-RCP-04)
  const [activeReceipt, setActiveReceipt] = useState<ReceiptRecord | null>(null);
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [occurredOn, setOccurredOn] = useState(getTodayWib());
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [visibleToFamily, setVisibleToFamily] = useState(false);
  const [needsManualKind, setNeedsManualKind] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const receiptsQuery = useQuery({
    queryKey: ['receipts'],
    queryFn: () => apiRequest<ReceiptListResponse>('/receipts'),
    enabled: isOnline,
  });

  const walletsQuery = useQuery({
    queryKey: ['wallets', false],
    queryFn: () => apiRequest<{ wallets: WalletItem[] }>('/wallets?includeArchived=false'),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'frequency'],
    queryFn: () =>
      apiRequest<{ categories: CategoryItem[] }>('/categories?includeArchived=false&sort=frequency'),
  });

  const activeWallets = walletsQuery.data?.wallets ?? [];
  const allCategories = categoriesQuery.data?.categories ?? [];

  const filteredCategories = useMemo(
    () => allCategories.filter((c) => c.kind === kind),
    [allCategories, kind]
  );

  const populateReviewForm = (receipt: ReceiptRecord) => {
    setActiveReceipt(receipt);
    setConfirmError(null);
    setVisibleToFamily(false);
    const ext = receipt.extracted;
    if (!ext) {
      setKind('expense');
      setNeedsManualKind(true);
      setAmount('');
      setOccurredOn(getTodayWib());
      setNote('');
      if (!walletId && activeWallets[0]) setWalletId(activeWallets[0].id);
      return;
    }

    const mappedKind: 'expense' | 'income' =
      ext.document_type === 'income_proof' ? 'income' : 'expense';
    setKind(mappedKind);
    setNeedsManualKind(ext.document_type === 'unknown');
    setAmount(ext.total > 0 ? String(ext.total) : '');
    setOccurredOn(ext.date || getTodayWib());
    setNote(
      [ext.merchant, ext.payment_method ? `(${ext.payment_method})` : '']
        .filter(Boolean)
        .join(' ')
    );

    if (activeWallets[0]) {
      setWalletId(activeWallets[0].id);
    }

    const catsForKind = allCategories.filter((c) => c.kind === mappedKind);
    const matchedCat = catsForKind.find(
      (c) => c.name.toLowerCase() === ext.suggested_category.toLowerCase()
    );
    setCategoryId(matchedCat?.id ?? catsForKind[0]?.id ?? '');
  };

  const handleFileChosen = async (file: File | undefined) => {
    if (!file || !user) return;
    setUploadError(null);
    setProcessing(true);

    try {
      // FR-RCP-01: Compress client-side (max 1600px, JPEG 0.8) & strip EXIF
      const compressed = await compressReceiptImage(file, 1600, 0.8);

      // FR-RCP-08: Queue offline if no internet
      if (!navigator.onLine) {
        await enqueueOfflineReceipt({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          userId: user.id,
          blob: compressed,
          fileName: 'struk.jpg',
          status: 'pending',
          createdAt: new Date().toISOString(),
        });
        await refreshQueue();
        showToast({
          message: 'Foto struk masuk antrean "Menunggu Pemrosesan" dan akan dipindai saat online.',
        });
        return;
      }

      const form = new FormData();
      form.append('file', compressed, 'struk.jpg');
      const res = await apiRequest<ReceiptUploadResponse>('/receipts', {
        method: 'POST',
        body: form,
      });
      await queryClient.invalidateQueries({ queryKey: ['receipts'] });
      populateReviewForm(res.receipt);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NETWORK_ERROR') {
        const compressed = await compressReceiptImage(file, 1600, 0.8).catch(() => file);
        await enqueueOfflineReceipt({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          userId: user.id,
          blob: compressed,
          fileName: 'struk.jpg',
          status: 'pending',
          createdAt: new Date().toISOString(),
        });
        await refreshQueue();
        showToast({
          message: 'Koneksi terputus. Foto struk masuk antrean "Menunggu Pemrosesan".',
        });
      } else {
        setUploadError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Pemindaian struk gagal. Anda bisa mencoba lagi atau mencatat manual.'
        );
      }
    } finally {
      setProcessing(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const confirmMutation = useMutation({
    mutationFn: async () => {
      if (!activeReceipt) throw new Error('Struk tidak ditemukan.');
      const parsedAmount = Math.trunc(Number(amount.replace(/[^\d]/g, '') || '0'));
      if (parsedAmount <= 0) throw new Error('Masukkan nominal total lebih dari Rp 0.');
      if (!walletId) throw new Error('Pilih dompet terlebih dahulu.');
      if (!categoryId) throw new Error('Pilih kategori terlebih dahulu.');

      return apiRequest(`/receipts/${activeReceipt.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          kind,
          amount: parsedAmount,
          occurredOn,
          walletId,
          categoryId,
          note: note.trim(),
          ...(user?.role === 'admin' ? { visibleToFamily } : {}),
        }),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['receipts'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['wallets'] }),
        queryClient.invalidateQueries({ queryKey: ['budgets'] }),
        queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
      ]);
      setActiveReceipt(null);
      showToast({ message: 'Transaksi dari struk berhasil disimpan.' });
      navigate('/transaksi');
    },
    onError: (err) => {
      setConfirmError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyimpan transaksi.'
      );
    },
  });

  const reprocessMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<ReceiptUploadResponse>(`/receipts/${id}/reprocess`, { method: 'POST' }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ['receipts'] });
      populateReviewForm(res.receipt);
    },
    onError: (err) => {
      showToast({
        message: err instanceof ApiError ? err.message : 'Gagal memproses ulang struk.',
        tone: 'error',
      });
    },
  });

  const acceptConsent = () => {
    localStorage.setItem(CONSENT_KEY, '1');
    setConsented(true);
  };

  const fc = activeReceipt?.extracted?.field_confidence;
  const lowTotal = fc ? fc.total < LOW_CONFIDENCE_THRESHOLD : false;
  const lowDate = fc ? fc.date < LOW_CONFIDENCE_THRESHOLD : false;
  const lowMerchant = fc ? fc.merchant < LOW_CONFIDENCE_THRESHOLD : false;
  const lowCategory = fc ? fc.suggested_category < LOW_CONFIDENCE_THRESHOLD : false;

  return (
    <div className="pb-6">
      <PageHeader
        title="Pindai Struk"
        subtitle="Foto struk belanja atau bukti transfer untuk dibaca otomatis."
        backTo="/"
      />

      {/* First-time Consent Notice (PRD 9.5 line 221) */}
      {!consented ? (
        <div className="surface-card space-y-4 p-6">
          <div className="flex items-start gap-3.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <ShieldCheckIcon size={22} />
            </div>
            <div className="space-y-1.5 text-sm">
              <h2 className="headline-text">Persetujuan Pemrosesan Gambar Struk</h2>
              <p style={{ color: 'var(--text-secondary)' }}>
                Untuk mengekstrak nominal, tanggal, dan kategori secara otomatis, foto struk yang
                Anda unggah akan dikirim melalui server ke penyedia API model vision (Gemini) hanya
                untuk pemrosesan. Metadata lokasi EXIF dihapus sebelum diunggah, dan foto asli
                disimpan pribadi di akun Anda serta dapat dihapus kapan saja.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={acceptConsent} className="btn-primary px-5 text-sm">
              Saya Mengerti dan Lanjutkan
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="btn-secondary px-5 text-sm"
            >
              Catat Manual Saja
            </button>
          </div>
        </div>
      ) : activeReceipt ? (
        /* Review Screen: Tinjau Hasil Pindai (FR-RCP-04..06, FR-RCP-10) */
        <div className="space-y-4">
          <div className="surface-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="headline-text">Tinjau Hasil Pindai</h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Periksa seluruh kolom sebelum menekan Simpan. Bidang bertanda perhatian perlu
                  dicek ulang.
                </p>
              </div>
              {activeReceipt.confidence !== null && (
                <span
                  className="rounded-full px-3 py-1 text-xs font-semibold"
                  style={{
                    backgroundColor:
                      activeReceipt.confidence >= LOW_CONFIDENCE_THRESHOLD
                        ? 'var(--income-soft)'
                        : 'var(--warning-soft)',
                    color:
                      activeReceipt.confidence >= LOW_CONFIDENCE_THRESHOLD
                        ? 'var(--income)'
                        : 'var(--warning)',
                  }}
                >
                  Keyakinan {Math.round(activeReceipt.confidence * 100)}%
                </span>
              )}
            </div>

            {activeReceipt.duplicateWarning && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl p-3.5 text-sm"
                style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
              >
                <TriangleAlertIcon size={18} className="mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">Kemungkinan transaksi duplikat terdeteksi</p>
                  <p className="mt-0.5 text-xs">
                    Sudah ada transaksi {formatRupiah(activeReceipt.duplicateWarning.amount)} pada{' '}
                    {activeReceipt.duplicateWarning.occurredOn} ({activeReceipt.duplicateWarning.note || activeReceipt.duplicateWarning.categoryName}).
                  </p>
                </div>
              </div>
            )}

            {needsManualKind && (
              <div
                className="rounded-2xl p-3 text-xs font-medium"
                style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
              >
                Jenis dokumen tidak dapat dipastikan otomatis. Pilih Pengeluaran atau Pemasukan secara manual di bawah.
              </div>
            )}

            {/* Preview original image */}
            <img
              src={`/api/v1/receipts/${activeReceipt.id}/image`}
              alt="Foto struk yang dipindai"
              width={600}
              height={800}
              className="max-h-56 w-full rounded-2xl object-contain"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            />

            {/* Editable Fields */}
            <div className="space-y-3.5">
              <div
                role="tablist"
                aria-label="Jenis transaksi"
                className="grid grid-cols-2 gap-1 rounded-2xl p-1"
                style={{ backgroundColor: 'var(--bg-secondary)' }}
              >
                {(['expense', 'income'] as const).map((item) => {
                  const active = kind === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setKind(item);
                        const firstCat = allCategories.find((c) => c.kind === item);
                        setCategoryId(firstCat?.id ?? '');
                      }}
                      className="min-h-[40px] rounded-xl text-sm font-semibold"
                      style={{
                        backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {item === 'expense' ? 'Pengeluaran' : 'Pemasukan'}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="rcp-total" className="mb-1 flex items-center justify-between text-xs font-medium">
                    <span>Total (Rupiah)</span>
                    {lowTotal && (
                      <span style={{ color: 'var(--warning)' }}>Periksa ulang</span>
                    )}
                  </label>
                  <RupiahInput
                    id="rcp-total"
                    value={amount}
                    onChange={setAmount}
                    placeholder="0"
                    style={lowTotal ? { borderColor: 'var(--warning)' } : undefined}
                  />
                </div>

                <div>
                  <label htmlFor="rcp-date" className="mb-1 flex items-center justify-between text-xs font-medium">
                    <span>Tanggal</span>
                    {lowDate && (
                      <span style={{ color: 'var(--warning)' }}>Periksa ulang</span>
                    )}
                  </label>
                  <DatePicker
                    id="rcp-date"
                    value={occurredOn}
                    onChange={setOccurredOn}
                    style={lowDate ? { borderColor: 'var(--warning)' } : undefined}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="rcp-cat" className="mb-1 flex items-center justify-between text-xs font-medium">
                    <span>Kategori</span>
                    {lowCategory && (
                      <span style={{ color: 'var(--warning)' }}>Periksa ulang</span>
                    )}
                  </label>
                  <SelectField
                    id="rcp-cat"
                    label="Kategori"
                    value={categoryId}
                    onChange={setCategoryId}
                    placeholder="Pilih kategori"
                    style={lowCategory ? { borderColor: 'var(--warning)' } : undefined}
                    options={filteredCategories.map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                </div>

                <div>
                  <label htmlFor="rcp-wallet" className="mb-1 block text-xs font-medium">
                    Dompet
                  </label>
                  <SelectField
                    id="rcp-wallet"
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
              </div>

              <div>
                <label htmlFor="rcp-note" className="mb-1 flex items-center justify-between text-xs font-medium">
                  <span>Nama Toko / Catatan</span>
                  {lowMerchant && (
                    <span style={{ color: 'var(--warning)' }}>Periksa ulang</span>
                  )}
                </label>
                <input
                  id="rcp-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="input-field"
                  style={lowMerchant ? { borderColor: 'var(--warning)' } : undefined}
                />
              </div>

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
                        backgroundColor: visibleToFamily
                          ? 'var(--accent-soft)'
                          : 'var(--bg-surface-solid)',
                        color: visibleToFamily ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {visibleToFamily ? <EyeIcon size={16} /> : <LockIcon size={16} />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Keluarga boleh lihat transaksi ini</p>
                      <p
                        className="mt-0.5 text-[11px] leading-snug"
                        style={{ color: 'var(--text-secondary)' }}
                      >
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
                    onClick={() => setVisibleToFamily((v) => !v)}
                    className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors"
                    style={{
                      backgroundColor: visibleToFamily
                        ? 'var(--accent)'
                        : 'var(--bg-surface-solid)',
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
            </div>

            {/* Extracted line items preview */}
            {activeReceipt.extracted && activeReceipt.extracted.items.length > 0 && (
              <div className="rounded-2xl p-3.5" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Rincian Item Terbaca ({activeReceipt.extracted.items.length})
                </p>
                <ul className="space-y-1 text-xs">
                  {activeReceipt.extracted.items.map((it, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span className="truncate">
                        {it.quantity}x {it.name}
                      </span>
                      <span className="tabular-nums shrink-0 font-medium">
                        {formatRupiah(it.price)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {confirmError && (
              <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
                {confirmError}
              </p>
            )}

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="btn-secondary px-5 text-sm"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={confirmMutation.isPending}
                onClick={() => confirmMutation.mutate()}
                className="btn-primary flex flex-1 items-center justify-center gap-2 text-base"
              >
                <CheckedIcon size={18} />
                <span>{confirmMutation.isPending ? 'Menyimpan...' : 'Simpan Transaksi'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Capture / Upload View */
        <div className="space-y-5">
          <section className="obsidian-hero p-6 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-white">
              <CameraIcon size={28} />
            </div>
            <h2 className="text-lg font-bold text-white">Ambil atau Pilih Foto Struk</h2>
            <p className="mx-auto mt-1 max-w-sm text-xs text-white/70">
              Gambar otomatis dikompres sebelum dikirim (maks. 1600 px, JPEG). Mendukung struk
              belanja, bukti transfer, dan slip pemasukan.
            </p>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handleFileChosen(e.target.files?.[0])}
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleFileChosen(e.target.files?.[0])}
            />

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={processing}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-[#0E0E11] transition-transform active:scale-95 disabled:opacity-50"
              >
                <CameraIcon size={18} />
                <span>{processing ? 'Memindai struk...' : 'Buka Kamera'}</span>
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => galleryInputRef.current?.click()}
                className="obsidian-pill inline-flex items-center gap-2 px-5 text-sm font-medium"
              >
                <UploadIcon size={17} />
                <span>Pilih dari Galeri</span>
              </button>
            </div>

            {receiptsQuery.data && (
              <p className="mt-4 text-xs text-white/65">
                Kuota hari ini: {receiptsQuery.data.remainingToday} dari{' '}
                {receiptsQuery.data.dailyLimit} pemindaian tersisa
              </p>
            )}
          </section>

          {uploadError && (
            <div
              role="alert"
              className="surface-card flex items-start gap-3 p-4 text-sm"
              style={{ borderColor: 'var(--expense)' }}
            >
              <TriangleAlertIcon size={18} color="var(--expense)" className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold" style={{ color: 'var(--expense)' }}>
                  Pemindaian Gagal
                </p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {uploadError}
                </p>
              </div>
            </div>
          )}

          {/* Offline Queued Receipts (FR-RCP-08) */}
          {pendingReceipts.length > 0 && (
            <section className="surface-card p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Antrean Menunggu Pemrosesan ({pendingReceipts.length})
                </h3>
                {isOnline && (
                  <button
                    type="button"
                    onClick={() => void syncNow()}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 text-xs"
                  >
                    <RefreshIcon size={14} />
                    <span>Proses Sekarang</span>
                  </button>
                )}
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Foto yang diambil saat offline akan otomatis dikirim dan dipindai begitu koneksi
                pulih.
              </p>
            </section>
          )}

          {/* Recent Scanned Receipts waiting review or failed */}
          {receiptsQuery.data && receiptsQuery.data.receipts.length > 0 && (
            <section aria-label="Riwayat pindai struk">
              <h3 className="mb-2 px-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Riwayat Pindai Terakhir
              </h3>
              <div className="surface-card overflow-hidden">
                <ul>
                  {receiptsQuery.data.receipts.slice(0, 8).map((r, idx, arr) => (
                    <li
                      key={r.id}
                      className={`flex min-h-[60px] items-center justify-between gap-3 px-4 py-3 ${
                        idx < arr.length - 1 ? 'hairline-b' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                          style={{ backgroundColor: 'var(--bg-secondary)' }}
                        >
                          {r.status === 'processed' ? (
                            <CheckedIcon size={18} color="var(--income)" />
                          ) : r.status === 'failed' ? (
                            <TriangleAlertIcon size={18} color="var(--expense)" />
                          ) : (
                            <ClockIcon size={18} color="var(--warning)" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {r.extracted?.merchant || 'Foto Struk'}
                          </p>
                          <p className="tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {r.extracted?.total ? formatRupiah(r.extracted.total) : 'Belum terbaca'} ·{' '}
                            {r.linkedTransactionId
                              ? 'Sudah tercatat'
                              : r.status === 'failed'
                                ? 'Gagal diproses'
                                : 'Menunggu tinjauan'}
                          </p>
                        </div>
                      </div>

                      {!r.linkedTransactionId && (
                        r.status === 'failed' ? (
                          <button
                            type="button"
                            disabled={reprocessMutation.isPending}
                            onClick={() => reprocessMutation.mutate(r.id)}
                            className="btn-secondary px-3 text-xs"
                          >
                            Coba Ulang
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => populateReviewForm(r)}
                            className="btn-primary px-3.5 text-xs"
                          >
                            Tinjau
                          </button>
                        )
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
