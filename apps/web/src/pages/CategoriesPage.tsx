import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest, CategoryItem } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { SegmentedControl } from '../components/MotionPrimitives';
import { PageHeader } from '../components/PageHeader';
import { PenIcon, PlusIcon } from '../components/icons';

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [showArchived, setShowArchived] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryItem | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['categories', kind, showArchived],
    queryFn: () =>
      apiRequest<{ categories: CategoryItem[] }>(
        `/categories?kind=${kind}&includeArchived=${showArchived}`
      ),
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
  };

  const openCreate = () => {
    setEditing(null);
    setName('');
    setError(null);
    setSheetOpen(true);
  };

  const openEdit = (cat: CategoryItem) => {
    setEditing(cat);
    setName(cat.name);
    setError(null);
    setSheetOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error('Nama kategori wajib diisi.');
      if (editing) {
        return apiRequest(`/categories/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: name.trim() }),
        });
      }
      return apiRequest('/categories', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), kind }),
      });
    },
    onSuccess: async () => {
      await invalidate();
      setSheetOpen(false);
      showToast({ message: editing ? 'Kategori diperbarui.' : 'Kategori baru ditambahkan.' });
    },
    onError: (err) => {
      setError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Gagal menyimpan kategori.'
      );
    },
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, isArchived }: { id: string; isArchived: boolean }) =>
      apiRequest(`/categories/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived }),
      }),
    onSuccess: async (_data, vars) => {
      await invalidate();
      setSheetOpen(false);
      showToast({ message: vars.isArchived ? 'Kategori diarsipkan.' : 'Kategori diaktifkan kembali.' });
    },
  });

  const categories = categoriesQuery.data?.categories ?? [];

  return (
    <div className="pb-6">
      <PageHeader
        title="Kategori"
        backTo="/lainnya"
        action={
          <button
            type="button"
            onClick={openCreate}
            className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
          >
            <PlusIcon size={16} />
            <span>Tambah</span>
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          layoutId="categories-kind-pill"
          ariaLabel="Jenis kategori"
          value={kind}
          onChange={setKind}
          className="w-full sm:w-72"
          options={[
            { value: 'expense', label: 'Pengeluaran' },
            { value: 'income', label: 'Pemasukan' },
          ]}
        />

        <label className="inline-flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="h-4 w-4 accent-[#0066D6]"
          />
          <span>Tampilkan arsip</span>
        </label>
      </div>

      {categoriesQuery.isLoading ? (
        <LoadingState label="Memuat kategori..." />
      ) : categoriesQuery.isError ? (
        <ErrorState
          message={
            categoriesQuery.error instanceof Error
              ? categoriesQuery.error.message
              : 'Kategori tidak dapat dimuat.'
          }
          onRetry={() => void categoriesQuery.refetch()}
        />
      ) : categories.length === 0 ? (
        <EmptyState
          title="Belum ada kategori"
          description="Tambahkan kategori agar pencatatan transaksi lebih teratur."
          actionLabel="Tambah Kategori"
          onAction={openCreate}
        />
      ) : (
        <div className="surface-card overflow-hidden">
          <ul>
            {categories.map((cat, idx) => (
              <li
                key={cat.id}
                className={idx < categories.length - 1 ? 'hairline-b' : ''}
                style={{ opacity: cat.isArchived ? 0.6 : 1 }}
              >
                <div className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-medium">{cat.name}</span>
                      {cat.isArchived && (
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                        >
                          Arsip
                        </span>
                      )}
                    </div>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Dipakai pada {cat.usageCount} transaksi
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => openEdit(cat)}
                    aria-label={`Ubah kategori ${cat.name}`}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 text-xs"
                  >
                    <PenIcon size={14} />
                    <span>Ubah</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={
          editing
            ? 'Ubah Kategori'
            : `Tambah Kategori ${kind === 'expense' ? 'Pengeluaran' : 'Pemasukan'}`
        }
        footer={
          <div className="flex items-center gap-3">
            {editing && (
              <button
                type="button"
                disabled={archiveMutation.isPending}
                onClick={() =>
                  archiveMutation.mutate({ id: editing.id, isArchived: !editing.isArchived })
                }
                className="btn-secondary px-4 text-sm"
              >
                {editing.isArchived ? 'Aktifkan' : 'Arsipkan'}
              </button>
            )}
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="btn-primary flex-1 text-base"
            >
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="cat-name" className="mb-1.5 block text-sm font-medium">
              Nama Kategori
            </label>
            <input
              id="cat-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Kebutuhan Anak, Parkir & Tol"
              maxLength={50}
              className="input-field"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {error}
            </p>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
