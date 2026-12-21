import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiRequest, NotificationsResponse } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
import { EmptyState, ErrorState, LoadingState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import {
  BellOffIcon,
  CheckedIcon,
  FilledBellIcon,
  InfoCircleIcon,
  RightChevronIcon,
} from '../components/icons';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [pushBusy, setPushBusy] = useState(false);

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<NotificationsResponse>('/notifications'),
  });

  const readAllMutation = useMutation({
    mutationFn: () => apiRequest('/notifications/read-all', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      showToast({ message: 'Semua notifikasi ditandai sudah dibaca.' });
    },
  });

  const readOneMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const handleTogglePush = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      showToast({
        message: 'Peramban ini belum mendukung Web Push. Gunakan Pusat Notifikasi dalam aplikasi.',
        tone: 'error',
      });
      return;
    }

    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();

      if (existing) {
        await apiRequest('/notifications/push-unsubscribe', {
          method: 'POST',
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        await existing.unsubscribe();
        await queryClient.invalidateQueries({ queryKey: ['notifications'] });
        showToast({ message: 'Notifikasi push dinonaktifkan di perangkat ini.' });
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast({ message: 'Izin notifikasi ditolak di peramban.', tone: 'error' });
        return;
      }

      const { publicKey } = await apiRequest<{ publicKey: string | null }>(
        '/notifications/vapid-public-key'
      );
      if (!publicKey) {
        showToast({
          message: 'Kunci VAPID Web Push belum dikonfigurasi di server.',
          tone: 'error',
        });
        return;
      }

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      const json = sub.toJSON();
      await apiRequest('/notifications/push-subscribe', {
        method: 'POST',
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      showToast({ message: 'Notifikasi push diaktifkan untuk perangkat ini.' });
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : 'Gagal mengatur notifikasi push. Pastikan aplikasi diakses melalui HTTPS atau localhost.',
        tone: 'error',
      });
    } finally {
      setPushBusy(false);
    }
  };

  const data = notifQuery.data;

  return (
    <div className="pb-6">
      <PageHeader
        title="Pusat Notifikasi"
        subtitle="Pengingat jatuh tempo utang/piutang, batas anggaran, setoran target, dan transaksi berulang."
        backTo="/"
        action={
          data && data.unreadCount > 0 ? (
            <button
              type="button"
              disabled={readAllMutation.isPending}
              onClick={() => readAllMutation.mutate()}
              className="btn-secondary inline-flex items-center gap-1.5 px-3.5 text-xs"
            >
              <CheckedIcon size={15} />
              <span>Tandai Semua Dibaca</span>
            </button>
          ) : undefined
        }
      />

      {/* Web Push VAPID Toggle Card (FR-NTF-02) */}
      <section className="surface-card mb-5 flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-start gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {data?.webPushSubscribed ? <FilledBellIcon size={19} /> : <BellOffIcon size={19} />}
          </span>
          <div>
            <p className="text-sm font-semibold">Notifikasi Push Perangkat (Web Push)</p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Pada iOS, notifikasi push hanya tersedia setelah aplikasi dipasang ke Layar Utama (iOS
              16.4 ke atas). Pusat Notifikasi ini tetap aktif sebagai cadangan.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={pushBusy || !data?.webPushSupported}
          onClick={() => void handleTogglePush()}
          className="btn-secondary px-4 text-xs"
        >
          {pushBusy
            ? 'Memproses...'
            : data?.webPushSubscribed
              ? 'Nonaktifkan Push'
              : 'Aktifkan Push'}
        </button>
      </section>

      {notifQuery.isLoading ? (
        <LoadingState label="Memuat notifikasi..." />
      ) : notifQuery.isError ? (
        <ErrorState
          message={
            notifQuery.error instanceof Error
              ? notifQuery.error.message
              : 'Notifikasi tidak dapat dimuat.'
          }
          onRetry={() => void notifQuery.refetch()}
        />
      ) : !data || data.notifications.length === 0 ? (
        <EmptyState
          icon={<FilledBellIcon size={24} />}
          title="Belum ada pengingat"
          description="Semua anggaran, utang/piutang, dan target keuangan Anda sedang dalam kondisi baik."
        />
      ) : (
        <div className="surface-card overflow-hidden">
          <ul>
            {data.notifications.map((n, idx) => {
              const unread = !n.readAt;
              return (
                <li
                  key={n.id}
                  className={idx < data.notifications.length - 1 ? 'hairline-b' : ''}
                  style={{ backgroundColor: unread ? 'var(--accent-soft)' : 'transparent' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (unread) readOneMutation.mutate(n.id);
                      if (n.link) navigate(n.link);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-opacity hover:opacity-85"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--accent)' }}
                      >
                        <InfoCircleIcon size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{n.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {n.body}
                        </p>
                      </div>
                    </div>
                    {n.link && <RightChevronIcon size={16} color="var(--text-secondary)" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
