import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError } from '../lib/api';
import {
  CameraIcon,
  DownloadIcon,
  EyeIcon,
  FileDescriptionIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from './icons';

const ACCEPTED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const ACCEPT_ATTR = 'image/jpeg,image/png,image/webp,application/pdf';
const MAX_BYTES = 8 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function validateAttachmentFile(file: File): string | null {
  if (!ACCEPTED_MIME.has(file.type)) {
    return 'Format tidak didukung. Pilih foto JPG, PNG, WebP, atau dokumen PDF.';
  }
  if (file.size > MAX_BYTES) {
    return 'Ukuran berkas melebihi batas maksimal 8 MB.';
  }
  if (file.size === 0) {
    return 'Berkas kosong tidak dapat diunggah.';
  }
  return null;
}

export async function uploadReceiptAttachment(
  file: File
): Promise<{ id: string; mimeType: string }> {
  const err = validateAttachmentFile(file);
  if (err) {
    throw new Error(err);
  }

  const form = new FormData();
  form.append('file', file);

  let response: Response;
  try {
    response = await fetch('/api/v1/receipts/attachment', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      body: form,
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Tidak dapat mengunggah bukti karena koneksi terputus.'
    );
  }

  const text = await response.text();
  let parsed: { receipt?: { id: string; mimeType: string }; error?: { code?: string; message?: string } } | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok || !parsed?.receipt) {
    throw new ApiError(
      response.status,
      parsed?.error?.code || 'UPLOAD_FAILED',
      parsed?.error?.message || 'Gagal mengunggah bukti transaksi.'
    );
  }

  return { id: parsed.receipt.id, mimeType: parsed.receipt.mimeType };
}

interface ReceiptAttachmentFieldProps {
  file: File | null;
  onFileChange: (file: File | null) => void;
  existingReceiptId?: string | null;
  existingMimeType?: string | null;
  onRemoveExisting?: () => void;
  disabled?: boolean;
  label?: string;
}

export function ReceiptAttachmentField({
  file,
  onFileChange,
  existingReceiptId = null,
  existingMimeType = null,
  onRemoveExisting,
  disabled = false,
  label = 'Bukti Pembayaran / Struk / Invoice (opsional)',
}: ReceiptAttachmentFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const previewUrl = useMemo(() => {
    if (!file || file.type === 'application/pdf') return null;
    return URL.createObjectURL(file);
  }, [file]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!picked) return;
    const err = validateAttachmentFile(picked);
    if (err) {
      setLocalError(err);
      return;
    }
    setLocalError(null);
    onFileChange(picked);
  };

  const hasLocalFile = Boolean(file);
  const hasExisting = !hasLocalFile && Boolean(existingReceiptId);
  const isLocalPdf = file?.type === 'application/pdf';
  const isExistingPdf = existingMimeType === 'application/pdf';

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="block text-xs font-medium"
        style={{ color: 'var(--text-secondary)' }}
      >
        {label}
      </label>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPT_ATTR}
        disabled={disabled}
        onChange={handleSelect}
        className="sr-only"
      />

      {hasLocalFile && file ? (
        <div
          className="flex items-center justify-between gap-3 rounded-2xl p-2.5"
          style={{
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-strong)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            {isLocalPdf ? (
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <FileDescriptionIcon size={22} />
              </div>
            ) : (
              <img
                src={previewUrl ?? ''}
                alt="Pratinjau bukti transaksi"
                className="h-12 w-12 shrink-0 rounded-xl object-cover"
                style={{ border: '1px solid var(--border-hairline)' }}
              />
            )}
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{file.name}</p>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {isLocalPdf ? 'Invoice PDF' : 'Foto Struk'} · {formatFileSize(file.size)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              className="rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors hover:opacity-80"
              style={{ backgroundColor: 'var(--bg-surface-solid)', color: 'var(--text-primary)' }}
            >
              Ganti
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-label="Hapus lampiran"
              onClick={() => {
                setLocalError(null);
                onFileChange(null);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-xl transition-colors"
              style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
            >
              <XIcon size={15} />
            </button>
          </div>
        </div>
      ) : hasExisting && existingReceiptId ? (
        <div
          className="flex items-center justify-between gap-3 rounded-2xl p-2.5"
          style={{
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            {isExistingPdf ? (
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <FileDescriptionIcon size={22} />
              </div>
            ) : (
              <img
                src={`/api/v1/receipts/${existingReceiptId}/image`}
                alt="Lampiran bukti saat ini"
                className="h-12 w-12 shrink-0 rounded-xl object-cover"
                style={{ border: '1px solid var(--border-hairline)' }}
              />
            )}
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">
                {isExistingPdf ? 'Invoice PDF terlampir' : 'Foto struk terlampir'}
              </p>
              <a
                href={`/api/v1/receipts/${existingReceiptId}/image`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-medium underline"
                style={{ color: 'var(--accent)' }}
              >
                Lihat berkas
              </a>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              className="rounded-xl px-2.5 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--bg-surface-solid)', color: 'var(--text-primary)' }}
            >
              Ganti
            </button>
            {onRemoveExisting && (
              <button
                type="button"
                disabled={disabled}
                aria-label="Hapus lampiran saat ini"
                onClick={onRemoveExisting}
                className="flex h-8 w-8 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
              >
                <XIcon size={15} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl border border-dashed px-3.5 py-2.5 text-left transition-colors hover:opacity-90 disabled:opacity-50"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--bg-secondary)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <CameraIcon size={17} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">
                Tambahkan foto struk atau invoice
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                JPG, PNG, WebP, atau PDF · maks 8 MB
              </p>
            </div>
          </div>
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--bg-surface-solid)', color: 'var(--text-primary)' }}
          >
            <UploadIcon size={13} />
            <span>Pilih</span>
          </span>
        </button>
      )}

      {localError && (
        <p role="alert" className="text-xs font-medium" style={{ color: 'var(--expense)' }}>
          {localError}
        </p>
      )}
    </div>
  );
}

interface ReceiptViewerProps {
  receiptId?: string | null;
  receiptMimeType?: string | null;
  canEdit?: boolean;
  onAttachFile?: (file: File) => void;
  onDeleteReceipt?: () => void;
  attaching?: boolean;
  deleting?: boolean;
}

export function ReceiptViewer({
  receiptId,
  receiptMimeType,
  canEdit = false,
  onAttachFile,
  onDeleteReceipt,
  attaching = false,
  deleting = false,
}: ReceiptViewerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const handlePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!picked || !onAttachFile) return;
    const err = validateAttachmentFile(picked);
    if (err) {
      setLocalError(err);
      return;
    }
    setLocalError(null);
    onAttachFile(picked);
  };

  const fileUrl = receiptId ? `/api/v1/receipts/${receiptId}/image` : null;
  const isPdf = receiptMimeType === 'application/pdf';

  return (
    <div className="space-y-2.5 pt-2">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTR}
        onChange={handlePick}
        className="sr-only"
      />

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          Bukti Pembayaran / Struk / Invoice
        </span>
        {receiptId && canEdit && (
          <div className="flex items-center gap-2">
            {onAttachFile && (
              <button
                type="button"
                disabled={attaching || deleting}
                onClick={() => inputRef.current?.click()}
                className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                <UploadIcon size={13} />
                <span>{attaching ? 'Mengunggah...' : 'Ganti'}</span>
              </button>
            )}
            {onDeleteReceipt && (
              <button
                type="button"
                disabled={attaching || deleting}
                onClick={onDeleteReceipt}
                className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold"
                style={{ color: 'var(--expense)' }}
              >
                <TrashIcon size={13} />
                <span>Hapus Bukti</span>
              </button>
            )}
          </div>
        )}
      </div>

      {receiptId && fileUrl ? (
        isPdf ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5"
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="flex items-center gap-3">
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <FileDescriptionIcon size={22} />
              </span>
              <div>
                <p className="text-sm font-semibold">Invoice / Bukti PDF</p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Dokumen terlampir pada transaksi ini
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex items-center gap-1.5 px-3 text-xs"
              >
                <EyeIcon size={14} />
                <span>Buka</span>
              </a>
              <a
                href={fileUrl}
                download={`bukti-transaksi-${receiptId}.pdf`}
                className="btn-primary inline-flex items-center gap-1.5 px-3 text-xs"
              >
                <DownloadIcon size={14} />
                <span>Unduh</span>
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <a
              href={fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block overflow-hidden rounded-2xl"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <img
                src={fileUrl}
                alt="Bukti pembayaran atau struk transaksi"
                width={600}
                height={800}
                className="max-h-72 w-full object-contain"
              />
            </a>
            <div className="flex items-center justify-end gap-2">
              <a
                href={fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                <EyeIcon size={14} />
                <span>Buka Ukuran Penuh</span>
              </a>
            </div>
          </div>
        )
      ) : canEdit && onAttachFile ? (
        <button
          type="button"
          disabled={attaching}
          onClick={() => inputRef.current?.click()}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-dashed px-3.5 py-2.5 text-left transition-colors hover:opacity-90 disabled:opacity-50"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--bg-secondary)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <CameraIcon size={17} />
            </span>
            <div>
              <p className="text-xs font-semibold">
                {attaching ? 'Mengunggah bukti...' : 'Lampirkan struk atau invoice (opsional)'}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Belum ada bukti · JPG, PNG, WebP, atau PDF
              </p>
            </div>
          </div>
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--bg-surface-solid)', color: 'var(--text-primary)' }}
          >
            <UploadIcon size={13} />
            <span>Unggah</span>
          </span>
        </button>
      ) : (
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Tidak ada lampiran struk atau invoice pada transaksi ini.
        </p>
      )}

      {localError && (
        <p role="alert" className="text-xs font-medium" style={{ color: 'var(--expense)' }}>
          {localError}
        </p>
      )}
    </div>
  );
}
