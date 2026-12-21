import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminUserItem, ApiError, apiRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { BottomSheet } from '../components/BottomSheet';
import { SelectField } from '../components/SelectField';
import { ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import {
  LockIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  UserPlusIcon,
  XIcon,
} from '../components/icons';

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [createError, setCreateError] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<AdminUserItem | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiRequest<{ users: AdminUserItem[] }>('/admin/users'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          displayName: displayName.trim(),
          temporaryPassword: tempPassword,
          role,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      setCreateOpen(false);
      setUsername('');
      setDisplayName('');
      setTempPassword('');
      setRole('member');
      setCreateError(null);
      showToast({ message: 'Akun anggota keluarga berhasil dibuat.' });
    },
    onError: (err) => {
      setCreateError(err instanceof ApiError ? err.message : 'Gagal membuat akun anggota.');
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/admin/users/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: async (_data, vars) => {
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      showToast({
        message: vars.isActive ? 'Akun anggota diaktifkan.' : 'Akun anggota dinonaktifkan.',
      });
    },
    onError: (err) => {
      showToast({
        message: err instanceof ApiError ? err.message : 'Gagal mengubah status akun.',
        tone: 'error',
      });
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => {
      if (!resetTarget) throw new Error('Anggota tidak dipilih.');
      return apiRequest(`/admin/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ temporaryPassword: resetPassword }),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      setResetTarget(null);
      setResetPassword('');
      setResetError(null);
      showToast({
        message: 'Kata sandi sementara diperbarui. Anggota wajib menggantinya saat masuk.',
      });
    },
    onError: (err) => {
      setResetError(err instanceof ApiError ? err.message : 'Gagal mengatur ulang kata sandi.');
    },
  });

  const users = usersQuery.data?.users ?? [];

  return (
    <div className="pb-6">
      <PageHeader
        title="Anggota Keluarga"
        subtitle="Admin hanya mengelola akun dan tidak dapat melihat data keuangan anggota lain."
        backTo="/lainnya"
        action={
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="btn-primary inline-flex items-center gap-1.5 px-4 text-sm"
          >
            <UserPlusIcon size={16} />
            <span>Tambah Anggota</span>
          </button>
        }
      />

      {usersQuery.isLoading ? (
        <LoadingState label="Memuat daftar anggota keluarga..." />
      ) : usersQuery.isError ? (
        <ErrorState
          message={
            usersQuery.error instanceof Error
              ? usersQuery.error.message
              : 'Daftar anggota tidak dapat dimuat.'
          }
          onRetry={() => void usersQuery.refetch()}
        />
      ) : (
        <div className="space-y-3">
          {users.map((member) => {
            const isSelf = member.id === currentUser?.id;
            return (
              <div
                key={member.id}
                className="surface-card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-semibold">{member.displayName}</h2>
                    {member.role === 'admin' && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        <ShieldCheckIcon size={12} />
                        <span>Admin</span>
                      </span>
                    )}
                    {!member.isActive && (
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--expense-soft)', color: 'var(--expense)' }}
                      >
                        Nonaktif
                      </span>
                    )}
                    {member.mustChangePassword && (
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                        style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                      >
                        Menunggu ganti sandi
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    @{member.username} {isSelf ? '(Akun Anda)' : ''}
                  </p>
                </div>

                {!isSelf && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(member);
                        setResetPassword('');
                        setResetError(null);
                      }}
                      className="btn-secondary inline-flex items-center gap-1.5 px-3 text-xs"
                    >
                      <LockIcon size={14} />
                      <span>Reset Sandi</span>
                    </button>
                    <button
                      type="button"
                      disabled={toggleStatusMutation.isPending}
                      onClick={() =>
                        toggleStatusMutation.mutate({
                          id: member.id,
                          isActive: !member.isActive,
                        })
                      }
                      className="btn-secondary inline-flex items-center gap-1.5 px-3 text-xs"
                      style={{ color: member.isActive ? 'var(--expense)' : 'var(--income)' }}
                    >
                      {member.isActive ? (
                        <>
                          <XIcon size={14} />
                          <span>Nonaktifkan</span>
                        </>
                      ) : (
                        <>
                          <UserCheckIcon size={14} />
                          <span>Aktifkan</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tambah Anggota Keluarga"
        footer={
          <button
            type="button"
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {createMutation.isPending ? 'Membuat akun...' : 'Buat Akun'}
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="adm-name" className="mb-1.5 block text-sm font-medium">
              Nama Tampilan
            </label>
            <input
              id="adm-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Contoh: Ibu, Ayah, Rina"
              className="input-field"
            />
          </div>
          <div>
            <label htmlFor="adm-user" className="mb-1.5 block text-sm font-medium">
              Nama Pengguna
            </label>
            <input
              id="adm-user"
              type="text"
              autoCapitalize="none"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Contoh: ibu"
              className="input-field"
            />
          </div>
          <div>
            <label htmlFor="adm-pw" className="mb-1.5 block text-sm font-medium">
              Kata Sandi Sementara (minimal 8 karakter)
            </label>
            <input
              id="adm-pw"
              type="text"
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              placeholder="Wajib diganti saat login pertama"
              className="input-field"
            />
          </div>
          <div>
            <label htmlFor="adm-role" className="mb-1.5 block text-sm font-medium">
              Peran
            </label>
            <SelectField
              id="adm-role"
              label="Peran Pengguna"
              value={role}
              onChange={(val) => setRole(val as 'member' | 'admin')}
              options={[
                { value: 'member', label: 'Anggota' },
                { value: 'admin', label: 'Admin Keluarga' },
              ]}
            />
          </div>
          {createError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {createError}
            </p>
          )}
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Kata Sandi: ${resetTarget?.displayName ?? ''}`}
        footer={
          <button
            type="button"
            disabled={resetMutation.isPending}
            onClick={() => resetMutation.mutate()}
            className="btn-primary w-full text-base"
          >
            {resetMutation.isPending ? 'Menyimpan...' : 'Atur Ulang Kata Sandi'}
          </button>
        }
      >
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Sesi aktif anggota ini akan otomatis dikeluarkan dan ia wajib mengganti kata sandi saat
            masuk kembali.
          </p>
          <div>
            <label htmlFor="adm-reset-pw" className="mb-1.5 block text-sm font-medium">
              Kata Sandi Sementara Baru (minimal 8 karakter)
            </label>
            <input
              id="adm-reset-pw"
              type="text"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className="input-field"
            />
          </div>
          {resetError && (
            <p role="alert" className="text-sm font-medium" style={{ color: 'var(--expense)' }}>
              {resetError}
            </p>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
